import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  addCartItem,
  fetchCart,
  fetchMenu,
  fetchOrderById,
  fetchOrdersBySession,
  fetchSession,
  placeOrder,
  saveSession,
  updateCartItemQuantity,
  updateCartLineItemQuantity,
} from './api/client'
import orderHeroPhoto from './assets/food/order-hero.jpg'
import risottoPhoto from './assets/food/risotto.jpg'
import './App.css'

const SESSION_STORAGE_KEY = 'forage_leaf_session_id'
const ORDER_STORAGE_KEY = 'forage_leaf_order_id'

const foodModules = import.meta.glob('./assets/food/*.jpg', { eager: true, import: 'default' })
const ingredientModules = import.meta.glob('./assets/ingredients/*.jpg', {
  eager: true,
  import: 'default',
})

function buildImageMap(modules) {
  const map = {}
  for (const [filePath, src] of Object.entries(modules)) {
    const match = filePath.match(/\/([^/]+)\.jpg$/i)
    if (match) {
      map[match[1]] = src
    }
  }
  return map
}

const imageMap = buildImageMap(foodModules)
const ingredientImageMap = buildImageMap(ingredientModules)

const ORDER_STATUS_LABELS = {
  received: 'Order received',
  preparing: 'Preparing',
  ready: 'Ready',
  completed: 'Completed',
  cancelled: 'Cancelled',
}

function resolveDishImage(item) {
  if (item.imageUrl) return item.imageUrl
  if (typeof item.imageKey === 'string' && /^https?:\/\//i.test(item.imageKey)) {
    return item.imageKey
  }
  return imageMap[item.imageKey] || risottoPhoto
}

function resolveIngredientImage(imageKey) {
  if (typeof imageKey === 'string' && /^https?:\/\//i.test(imageKey)) {
    return imageKey
  }
  return ingredientImageMap[imageKey] || imageMap[imageKey] || risottoPhoto
}

function formatInr(amount) {
  const num = Number(amount || 0)
  return Number.isInteger(num) ? `₹${num}` : `₹${num.toFixed(2)}`
}

function summarizeCartQuantities(cartItems) {
  const byMenuId = {}
  for (const item of cartItems || []) {
    byMenuId[item.menuItemId] = (byMenuId[item.menuItemId] || 0) + item.quantity
  }
  return byMenuId
}

function buildDefaultSelections(dish) {
  const next = {}
  for (const group of dish?.customizationGroups || []) {
    if (group.type === 'single' && group.required && group.options?.length > 0) {
      next[group.id] = [group.options[0].id]
    } else {
      next[group.id] = []
    }
  }
  return next
}

function App() {
  const [screen, setScreen] = useState('welcome')
  const [sessionId, setSessionId] = useState(() => localStorage.getItem(SESSION_STORAGE_KEY) || '')
  const [name, setName] = useState('')
  const [orderType, setOrderType] = useState('Dine-in')

  const [dishes, setDishes] = useState([])
  const [categories, setCategories] = useState(['All'])
  const [subcategoriesByCategory, setSubcategoriesByCategory] = useState({})
  const [menuLoading, setMenuLoading] = useState(true)
  const [menuError, setMenuError] = useState('')

  const [category, setCategory] = useState('All')
  const [subCategory, setSubCategory] = useState('All Mains')
  const [searchOpen, setSearchOpen] = useState(false)
  const [search, setSearch] = useState('')

  const [cartItems, setCartItems] = useState([])
  const [serverCartTotals, setServerCartTotals] = useState({ itemCount: 0, totalAmount: 0 })
  const [selectedDish, setSelectedDish] = useState(null)

  const [detailSelections, setDetailSelections] = useState({})
  const [detailInstructions, setDetailInstructions] = useState('')
  const [detailQuantity, setDetailQuantity] = useState(1)
  const [addingDetail, setAddingDetail] = useState(false)

  const [submittingSession, setSubmittingSession] = useState(false)
  const [placingOrder, setPlacingOrder] = useState(false)
  const [actionError, setActionError] = useState('')
  const [activeOrder, setActiveOrder] = useState(null)

  useEffect(() => {
    const t = setTimeout(() => setScreen('order'), 2400)
    return () => clearTimeout(t)
  }, [])

  const applyCartSummary = useCallback((cartSummary) => {
    setCartItems(cartSummary?.items || [])
    setServerCartTotals({
      itemCount: cartSummary?.itemCount || 0,
      totalAmount: cartSummary?.totalAmount || 0,
    })
  }, [])

  const applyMenuData = useCallback((data) => {
    const loadedDishes = (data.items || []).map((item) => ({
      ...item,
      image: resolveDishImage(item),
    }))
    const loadedCategories = ['All', ...(data.categories || []).map((c) => c.name)]
    const loadedSubs = {}
    for (const [catName, subs] of Object.entries(data.subcategoriesByCategory || {})) {
      loadedSubs[catName] = [`All ${catName}`, ...subs.map((s) => s.name)]
    }
    setDishes(loadedDishes)
    setCategories(loadedCategories)
    setSubcategoriesByCategory(loadedSubs)
  }, [])

  const retryLoadMenu = useCallback(async () => {
    setMenuLoading(true)
    setMenuError('')
    try {
      const data = await fetchMenu()
      applyMenuData(data)
    } catch (err) {
      setMenuError(err.message || 'Unable to load menu right now.')
    } finally {
      setMenuLoading(false)
    }
  }, [applyMenuData])

  useEffect(() => {
    let cancelled = false
    fetchMenu()
      .then((data) => {
        if (cancelled) return
        applyMenuData(data)
      })
      .catch((err) => {
        if (cancelled) return
        setMenuError(err.message || 'Unable to load menu right now.')
      })
      .finally(() => {
        if (!cancelled) setMenuLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [applyMenuData])

  // Restore saved session, cart, and latest order if still present on server
  useEffect(() => {
    const savedSessionId = localStorage.getItem(SESSION_STORAGE_KEY)
    if (!savedSessionId) return

    let cancelled = false
    async function restore() {
      try {
        const [session, cartSummary, sessionOrders] = await Promise.all([
          fetchSession(savedSessionId),
          fetchCart(savedSessionId),
          fetchOrdersBySession(savedSessionId),
        ])
        if (cancelled) return
        setSessionId(session.id)
        if (session.customerName) setName(session.customerName)
        if (session.orderType) setOrderType(session.orderType)
        applyCartSummary(cartSummary)

        const savedOrderId = localStorage.getItem(ORDER_STORAGE_KEY)
        const matchedOrder =
          (savedOrderId && sessionOrders.find((o) => o.id === savedOrderId)) || sessionOrders[0] || null
        if (matchedOrder) {
          setActiveOrder(matchedOrder)
        }
      } catch (err) {
        if (cancelled) return
        if (err.status === 404) {
          localStorage.removeItem(SESSION_STORAGE_KEY)
          localStorage.removeItem(ORDER_STORAGE_KEY)
          setSessionId('')
        }
      }
    }

    restore()
    return () => {
      cancelled = true
    }
  }, [applyCartSummary])

  // Poll live order status when viewing the status screen
  useEffect(() => {
    if (screen !== 'status' || !activeOrder?.id || !sessionId) return
    let cancelled = false

    async function refreshOrder() {
      try {
        const updated = await fetchOrderById(sessionId, activeOrder.id)
        if (!cancelled) setActiveOrder(updated)
      } catch {
        // Keep last known order state if transient refresh fails
      }
    }

    refreshOrder()
    const timer = setInterval(refreshOrder, 5000)
    return () => {
      cancelled = true
      clearInterval(timer)
    }
  }, [screen, activeOrder?.id, sessionId])

  const cart = useMemo(() => summarizeCartQuantities(cartItems), [cartItems])
  const count = serverCartTotals.itemCount
  const total = serverCartTotals.totalAmount

  const activeSubcategories = subcategoriesByCategory[category] || []

  const filtered = useMemo(
    () =>
      dishes.filter((d) => {
        const matchCat = category === 'All' || d.category === category
        const matchSub =
          activeSubcategories.length === 0 ||
          subCategory === `All ${category}` ||
          d.subcategory === subCategory
        const matchSearch =
          !search.trim() ||
          `${d.name} ${d.description} ${d.detailedDescription || ''} ${d.category} ${d.subcategory}`
            .toLowerCase()
            .includes(search.toLowerCase())
        return matchCat && matchSub && matchSearch
      }),
    [dishes, category, activeSubcategories.length, subCategory, search],
  )

  const isFiltered =
    Boolean(search.trim()) ||
    category !== 'All' ||
    (activeSubcategories.length > 0 && subCategory !== `All ${category}`)

  function openDishDetail(dish) {
    setActionError('')
    setSelectedDish(dish)
    setDetailSelections(buildDefaultSelections(dish))
    setDetailInstructions('')
    setDetailQuantity(1)
  }

  function changeCategory(c) {
    setCategory(c)
    setSubCategory(`All ${c}`)
  }

  async function ensureSession() {
    if (sessionId) return sessionId
    const session = await saveSession({
      customerName: name,
      orderType,
    })
    setSessionId(session.id)
    localStorage.setItem(SESSION_STORAGE_KEY, session.id)
    return session.id
  }

  async function handleContinueFromOrder() {
    if (submittingSession) return
    setSubmittingSession(true)
    setActionError('')
    try {
      const session = await saveSession({
        sessionId: sessionId || undefined,
        customerName: name,
        orderType,
      })
      setSessionId(session.id)
      localStorage.setItem(SESSION_STORAGE_KEY, session.id)
      setScreen('menu')
    } catch (err) {
      setActionError(err.message || 'Could not start your session. Please try again.')
    } finally {
      setSubmittingSession(false)
    }
  }

  async function add(id) {
    setActionError('')
    try {
      const sid = await ensureSession()
      const cartSummary = await addCartItem(sid, id, 1)
      applyCartSummary(cartSummary)
    } catch (err) {
      setActionError(err.message || 'Could not update cart.')
    }
  }

  async function remove(id) {
    setActionError('')
    const matchingRows = cartItems.filter((item) => item.menuItemId === id)
    if (matchingRows.length === 0) return
    const targetRow =
      matchingRows.find((item) => item.configKey === 'default') ||
      matchingRows[matchingRows.length - 1]
    const nextQty = targetRow.quantity - 1
    try {
      const sid = await ensureSession()
      const cartSummary = targetRow.id
        ? await updateCartLineItemQuantity(sid, targetRow.id, nextQty)
        : await updateCartItemQuantity(sid, id, nextQty, targetRow.configKey)
      applyCartSummary(cartSummary)
    } catch (err) {
      setActionError(err.message || 'Could not update cart.')
    }
  }

  async function updateLineItem(cartItemId, nextQty) {
    setActionError('')
    try {
      const sid = await ensureSession()
      const cartSummary = await updateCartLineItemQuantity(sid, cartItemId, nextQty)
      applyCartSummary(cartSummary)
    } catch (err) {
      setActionError(err.message || 'Could not update cart.')
    }
  }

  async function handleAddDetailToOrder() {
    if (!selectedDish || addingDetail) return
    setActionError('')

    const selectedOptions = []
    for (const group of selectedDish.customizationGroups || []) {
      const chosenIds = detailSelections[group.id] || []
      if (group.required && chosenIds.length === 0) {
        setActionError(`Please select an option for ${group.title}.`)
        return
      }
      for (const optId of chosenIds) {
        selectedOptions.push({ groupId: group.id, optionId: optId })
      }
    }

    setAddingDetail(true)
    try {
      const sid = await ensureSession()
      const cartSummary = await addCartItem(sid, selectedDish.id, detailQuantity, {
        selectedOptions,
        specialInstructions: detailInstructions,
      })
      applyCartSummary(cartSummary)
      setSelectedDish(null)
    } catch (err) {
      setActionError(err.message || 'Could not add item to order.')
    } finally {
      setAddingDetail(false)
    }
  }

  function toggleDetailOption(group, optionId) {
    setDetailSelections((prev) => {
      const current = prev[group.id] || []
      if (group.type === 'single') {
        return { ...prev, [group.id]: [optionId] }
      }
      const exists = current.includes(optionId)
      const next = exists ? current.filter((id) => id !== optionId) : [...current, optionId]
      return { ...prev, [group.id]: next }
    })
  }

  async function handlePlaceOrder() {
    if (placingOrder || count === 0) return
    setPlacingOrder(true)
    setActionError('')
    try {
      const sid = await ensureSession()
      const order = await placeOrder(sid, {
        customerName: name,
        orderType,
      })
      setActiveOrder(order)
      localStorage.setItem(ORDER_STORAGE_KEY, order.id)
      setCartItems([])
      setServerCartTotals({ itemCount: 0, totalAmount: 0 })
      setScreen('status')
    } catch (err) {
      setActionError(err.message || 'Could not place your order. Please try again.')
    } finally {
      setPlacingOrder(false)
    }
  }

  if (screen === 'welcome')
    return (
      <div className="welcome">
        <div className="welcome-photo" />
        <div className="welcome-gradient" />
        <div className="welcome-copy">
          <h1>Forage &amp; Leaf</h1>
          <p>Boutique Seasonal Dining</p>
          <div className="dots">
            <i />
            <i />
            <i />
          </div>
          <small>Preparing your menu...</small>
        </div>
      </div>
    )

  if (screen === 'order')
    return (
      <div className="order-screen">
        <div className="order-hero">
          <img src={orderHeroPhoto} alt="Dining table" />
          <div className="order-scrim" />
        </div>
        <div className="order-card">
          <div className="brand-kicker">FORAGE &amp; LEAF</div>
          <h1>
            How would you
            <br />
            like to order?
          </h1>
          <p>Let's make this meal yours.</p>
          <label>
            Your name
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Enter your name"
              maxLength={80}
            />
          </label>
          <div className="order-choices">
            <button
              className={orderType === 'Dine-in' ? 'chosen' : ''}
              onClick={() => setOrderType('Dine-in')}
            >
              <span className="material-symbols-outlined">table_restaurant</span>
              <b>Dine-in</b>
              <small>Enjoy at our table</small>
            </button>
            <button
              className={orderType === 'Takeaway' ? 'chosen' : ''}
              onClick={() => setOrderType('Takeaway')}
            >
              <span className="material-symbols-outlined">takeout_dining</span>
              <b>Takeaway</b>
              <small>Take it with you</small>
            </button>
          </div>
          {actionError && <p className="api-error">{actionError}</p>}
          <button className="continue" onClick={handleContinueFromOrder} disabled={submittingSession}>
            {submittingSession ? 'Starting...' : 'Continue'} <span>→</span>
          </button>
        </div>
      </div>
    )

  if (screen === 'cart')
    return (
      <>
        <header className="topbar">
          <button className="back" onClick={() => setScreen('menu')}>
            ‹
          </button>
          <h1>Your Cart</h1>
        </header>
        <main className="cart-page">
          {actionError && <p className="api-error">{actionError}</p>}
          {count === 0 ? (
            <div className="empty">
              <span className="material-symbols-outlined">shopping_bag</span>
              <h2>Your cart is empty</h2>
              <p>Find something delicious in the menu.</p>
              <button onClick={() => setScreen('menu')}>Browse menu</button>
            </div>
          ) : (
            <>
              {cartItems.map((item) => {
                const dishImage = resolveDishImage(item)
                const optionsSummary = (item.selectedOptions || []).map((o) => o.label).join(' · ')
                return (
                  <div className="cart-row" key={item.id || `${item.menuItemId}-${item.configKey}`}>
                    <img src={dishImage} alt={item.name} />
                    <div className="cart-row-info">
                      <b>{item.name}</b>
                      <small>{formatInr(item.unitPrice)} each</small>
                      {optionsSummary && <small className="cart-item-meta">{optionsSummary}</small>}
                      {item.specialInstructions && (
                        <small className="cart-item-meta">Note: {item.specialInstructions}</small>
                      )}
                      <Stepper
                        quantity={item.quantity}
                        minus={() => updateLineItem(item.id, item.quantity - 1)}
                        plus={() => updateLineItem(item.id, item.quantity + 1)}
                      />
                    </div>
                    <strong>{formatInr(item.lineTotal)}</strong>
                  </div>
                )
              })}
              <div className="total-row">
                <span>Total</span>
                <strong>{formatInr(total)}</strong>
              </div>
              <button className="continue" onClick={handlePlaceOrder} disabled={placingOrder}>
                {placingOrder ? 'Placing order...' : `Place order · ${formatInr(total)}`}
              </button>
            </>
          )}
        </main>
        <BottomNav
          active="cart"
          count={count}
          total={total}
          onMenu={() => setScreen('menu')}
          onCart={() => setScreen('cart')}
          onStatus={() => setScreen('status')}
        />
      </>
    )

  if (screen === 'status') {
    const displayName = activeOrder?.customerName || name
    const statusLabel = activeOrder
      ? ORDER_STATUS_LABELS[activeOrder.status] || activeOrder.status
      : 'No active order'

    return (
      <>
        <header className="topbar">
          <button className="back" onClick={() => setScreen('menu')}>
            ‹
          </button>
          <h1>Order Status</h1>
        </header>
        <main className="status-page">
          <span className="material-symbols-outlined status-icon">restaurant</span>
          {activeOrder ? (
            <>
              <h2>You're all set{displayName ? `, ${displayName}` : ''}.</h2>
              <p>
                Order {activeOrder.orderNumber} ({activeOrder.orderType}) · {activeOrder.itemCount}{' '}
                {activeOrder.itemCount === 1 ? 'item' : 'items'} · {formatInr(activeOrder.totalAmount)}.
              </p>
            </>
          ) : (
            <>
              <h2>No order placed yet{displayName ? `, ${displayName}` : ''}.</h2>
              <p>Add dishes from the menu and place your order to track it here.</p>
            </>
          )}
          <div className="status-pill">{statusLabel}</div>
          <button className="continue" onClick={() => setScreen('menu')}>
            Back to menu
          </button>
        </main>
        <BottomNav
          active="status"
          count={count}
          total={total}
          onMenu={() => setScreen('menu')}
          onCart={() => setScreen('cart')}
          onStatus={() => setScreen('status')}
        />
      </>
    )
  }

  if (selectedDish) {
    const groups = selectedDish.customizationGroups || []
    const requiredGroups = groups.filter((g) => g.required)
    const optionalGroups = groups.filter((g) => !g.required)

    let modifierDelta = 0
    for (const group of groups) {
      const chosenIds = detailSelections[group.id] || []
      for (const opt of group.options || []) {
        if (chosenIds.includes(opt.id)) {
          modifierDelta += Number(opt.priceDelta || 0)
        }
      }
    }
    const detailUnitTotal = Number((selectedDish.price + modifierDelta).toFixed(2))
    const detailOrderTotal = Number((detailUnitTotal * detailQuantity).toFixed(2))
    const featuredIngredients = selectedDish.featuredIngredients || []

    return (
      <>
        <header className="topbar">
          <button
            className="topbar-title-btn"
            onClick={() => setSelectedDish(null)}
            aria-label="Back to menu"
          >
            <h1>Menu</h1>
          </button>
          <button
            className="search-icon"
            aria-label="Search menu"
            onClick={() => {
              setSelectedDish(null)
              setSearchOpen(true)
            }}
          >
            <span className="material-symbols-outlined">search</span>
          </button>
        </header>

        <main className="detail-page">
          <div className="detail-hero">
            <img className="detail-image" src={selectedDish.image} alt={selectedDish.name} />
            <button
              className="detail-back-fab"
              onClick={() => setSelectedDish(null)}
              aria-label="Go back"
            >
              <span className="material-symbols-outlined">chevron_left</span>
            </button>
          </div>

          <section className="detail-panel">
            <div className="diet-label">
              <span className={`diet-dot ${selectedDish.veg ? 'veg' : 'nonveg'}`} />
              {selectedDish.veg ? 'VEGETARIAN' : 'NON-VEGETARIAN'}
            </div>
            <h1>{selectedDish.name}</h1>
            <div className="detail-price-row">
              <strong className="detail-price">{formatInr(selectedDish.price)}</strong>
              <span className="detail-serving">· {selectedDish.servingInfo || 'Serves 1'}</span>
            </div>
            <p className="detail-description">
              {selectedDish.detailedDescription || selectedDish.description}
            </p>
          </section>

          {featuredIngredients.length > 0 && (
            <section className="detail-section">
              <div className="detail-section-head">
                <h2>Featured Ingredients</h2>
              </div>
              <div className="ingredients-strip">
                {featuredIngredients.map((ing) => (
                  <div className="ingredient-card" key={`${selectedDish.id}-${ing.name}`}>
                    <img
                      src={resolveIngredientImage(ing.imageKey)}
                      alt={ing.name}
                      loading="lazy"
                    />
                    <span>{ing.name}</span>
                  </div>
                ))}
              </div>
            </section>
          )}

          {requiredGroups.map((group) => {
            const chosenIds = detailSelections[group.id] || []
            return (
              <section className="detail-section" key={group.id}>
                <div className="detail-section-head">
                  <h2>{group.title}</h2>
                  <span className="badge-required">REQUIRED</span>
                </div>
                <div className="option-list">
                  {(group.options || []).map((opt) => {
                    const selected = chosenIds.includes(opt.id)
                    return (
                      <button
                        type="button"
                        key={opt.id}
                        className={`option-card ${selected ? 'selected' : ''}`}
                        onClick={() => toggleDetailOption(group, opt.id)}
                      >
                        <span className="option-left">
                          <span className={`option-radio ${selected ? 'checked' : ''}`} />
                          <span className="option-label">{opt.label}</span>
                        </span>
                        {Number(opt.priceDelta) > 0 && (
                          <span className="option-delta">+{formatInr(opt.priceDelta)}</span>
                        )}
                      </button>
                    )
                  })}
                </div>
              </section>
            )
          })}

          {optionalGroups.map((group) => {
            const chosenIds = detailSelections[group.id] || []
            return (
              <section className="detail-section" key={group.id}>
                <div className="detail-section-head">
                  <h2>{group.title}</h2>
                  <span className="badge-optional">Optional</span>
                </div>
                <div className="option-list">
                  {(group.options || []).map((opt) => {
                    const selected = chosenIds.includes(opt.id)
                    return (
                      <button
                        type="button"
                        key={opt.id}
                        className={`option-card ${selected ? 'selected' : ''}`}
                        onClick={() => toggleDetailOption(group, opt.id)}
                      >
                        <span className="option-left">
                          <span className={`option-check ${selected ? 'checked' : ''}`}>
                            {selected && <span className="material-symbols-outlined">check</span>}
                          </span>
                          <span className="option-label">{opt.label}</span>
                        </span>
                        {Number(opt.priceDelta) > 0 && (
                          <span className="option-delta">+{formatInr(opt.priceDelta)}</span>
                        )}
                      </button>
                    )
                  })}
                </div>
              </section>
            )
          })}

          <section className="detail-section">
            <div className="detail-section-head">
              <h2>Special Instructions</h2>
            </div>
            <textarea
              className="instructions-box"
              value={detailInstructions}
              onChange={(e) => setDetailInstructions(e.target.value)}
              placeholder="Any allergies or specific notes?"
              maxLength={300}
              rows={3}
            />
          </section>

          {actionError && <p className="api-error">{actionError}</p>}
        </main>

        <div className="detail-bottom-bar">
          <div className="detail-qty-stepper">
            <button
              type="button"
              onClick={() => setDetailQuantity((q) => Math.max(1, q - 1))}
              aria-label="Decrease quantity"
            >
              −
            </button>
            <span>{detailQuantity}</span>
            <button
              type="button"
              onClick={() => setDetailQuantity((q) => Math.min(99, q + 1))}
              aria-label="Increase quantity"
            >
              +
            </button>
          </div>
          <button
            type="button"
            className="detail-add-btn"
            onClick={handleAddDetailToOrder}
            disabled={addingDetail}
          >
            <span>{addingDetail ? 'Adding...' : 'Add to Order'}</span>
            <strong>{formatInr(detailOrderTotal)}</strong>
          </button>
        </div>
      </>
    )
  }

  return (
    <>
      {searchOpen ? (
        <header className="topbar topbar-search">
          <div className="search-pill">
            <span className="material-symbols-outlined">search</span>
            <input
              autoFocus
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search dishes..."
              aria-label="Search dishes"
            />
            {search && (
              <button
                type="button"
                className="search-clear"
                aria-label="Clear search"
                onClick={() => setSearch('')}
              >
                ×
              </button>
            )}
          </div>
          <button
            type="button"
            className="search-cancel"
            onClick={() => {
              setSearch('')
              setSearchOpen(false)
            }}
          >
            Cancel
          </button>
        </header>
      ) : (
        <header className="topbar">
          <h1>Menu</h1>
          <button
            className="search-icon"
            aria-label="Search menu"
            onClick={() => setSearchOpen(true)}
          >
            <span className="material-symbols-outlined">search</span>
          </button>
        </header>
      )}
      <main className="menu-page">
        <div className="category-strip">
          {categories.map((c) => (
            <button
              key={c}
              className={`chip ${category === c ? 'active' : ''}`}
              onClick={() => changeCategory(c)}
            >
              {c}
            </button>
          ))}
        </div>
        {activeSubcategories.length > 0 && (
          <div className="subcategory-strip">
            {activeSubcategories.map((c) => (
              <button
                key={c}
                className={`subchip ${subCategory === c ? 'active' : ''}`}
                onClick={() => setSubCategory(c)}
              >
                {c}
              </button>
            ))}
          </div>
        )}
        {isFiltered && !menuLoading && !menuError && (
          <div className="filter-status-row">
            <span>
              {filtered.length} {filtered.length === 1 ? 'dish' : 'dishes'} found
              {search.trim() ? ` for "${search.trim()}"` : ''}
            </span>
            <small>FILTERED</small>
          </div>
        )}
        {actionError && <p className="api-error">{actionError}</p>}
        {menuLoading ? (
          <div className="no-results">Loading menu...</div>
        ) : menuError ? (
          <div className="no-results">
            <p>{menuError}</p>
            <button className="subchip" onClick={retryLoadMenu}>
              Retry
            </button>
          </div>
        ) : (
          <div className="dish-list">
            {filtered.map((d) => (
              <article className="dish-card" key={d.id}>
                <button className="dish-photo" onClick={() => openDishDetail(d)}>
                  <img src={d.image} alt={d.name} />
                </button>
                <div className="dish-content">
                  <button
                    type="button"
                    className="dish-info-btn"
                    onClick={() => openDishDetail(d)}
                  >
                    <div className="dish-title-price">
                      <div className="dish-title">
                        <span className={`diet-dot ${d.veg ? 'veg' : 'nonveg'}`} />
                        <h3>{d.name}</h3>
                      </div>
                      <strong>{formatInr(d.price)}</strong>
                    </div>
                    <p>{d.description}</p>
                  </button>
                  <div className="dish-actions">
                    {cart[d.id] ? (
                      <Stepper
                        quantity={cart[d.id]}
                        minus={() => remove(d.id)}
                        plus={() => add(d.id)}
                      />
                    ) : (
                      <button className="add-btn" onClick={() => add(d.id)}>
                        ADD
                      </button>
                    )}
                  </div>
                </div>
              </article>
            ))}
            {filtered.length === 0 && <div className="no-results">No dishes found.</div>}
          </div>
        )}
      </main>
      <BottomNav
        active="menu"
        count={count}
        total={total}
        onMenu={() => setScreen('menu')}
        onCart={() => setScreen('cart')}
        onStatus={() => setScreen('status')}
      />
    </>
  )
}

function Stepper({ quantity, minus, plus }) {
  return (
    <div className="stepper">
      <button onClick={minus} aria-label="Remove one">
        −
      </button>
      <span>{quantity}</span>
      <button onClick={plus} aria-label="Add one">
        ＋
      </button>
    </div>
  )
}

function BottomNav({ active, count, total, onMenu, onCart, onStatus }) {
  return (
    <nav className="bottom-nav">
      <button className={`nav-menu ${active === 'menu' ? 'selected' : ''}`} onClick={onMenu}>
        <span className="material-symbols-outlined">restaurant_menu</span>
        <small>Menu</small>
      </button>
      <button className="nav-cart" onClick={onCart}>
        <span className="nav-cart-left">
          <span className="material-symbols-outlined">shopping_bag</span>
          <b>View Cart</b>
          {count > 0 && <small>{count}</small>}
        </span>
        <strong>{formatInr(total)}</strong>
      </button>
      <button className={`nav-menu ${active === 'status' ? 'selected' : ''}`} onClick={onStatus}>
        <span className="material-symbols-outlined">local_shipping</span>
        <small>Status</small>
      </button>
    </nav>
  )
}

export default App
