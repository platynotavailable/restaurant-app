import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { getGroupLimits, matchesMenuSearch } from '../server/validation'
import {
  addCartItem,
  applyPromoCode,
  cancelOrder,
  fetchCart,
  fetchMenu,
  fetchOrderById,
  fetchOrdersBySession,
  fetchSession,
  placeOrder,
  removePromoCode,
  saveSession,
  updateCartLineItem,
  updateCartLineItemQuantity,
  updateOrderKitchen,
  updateOrderStatus,
} from './api/client'
import orderHeroPhoto from './assets/food/order-hero.jpg'
import risottoPhoto from './assets/food/risotto.jpg'
import './App.css'

const SESSION_STORAGE_KEY = 'forage_leaf_session_id'
const ORDER_STORAGE_KEY = 'forage_leaf_order_id'
const UI_STATE_STORAGE_KEY = 'forage_leaf_ui_state_v1'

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

const EMPTY_CART_TOTALS = {
  itemCount: 0,
  subtotal: 0,
  promoCode: null,
  promoLabel: null,
  discountRate: 0,
  discountAmount: 0,
  taxableSubtotal: 0,
  taxRate: 0.05,
  taxAmount: 0,
  totalAmount: 0,
}

const DIETARY_FILTERS = [
  { id: 'all', label: 'All Diets' },
  { id: 'veg', label: 'Veg' },
  { id: 'vegan', label: 'Vegan' },
  { id: 'gf', label: 'Gluten Free' },
  { id: 'jain', label: 'Jain Option' },
]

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

function formatOrderClock(isoString) {
  if (!isoString) return ''
  try {
    return new Date(isoString).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
  } catch {
    return ''
  }
}

const ITEM_STATUS_LABELS = {
  queued: 'Queued',
  preparing: 'Preparing',
  ready: 'Ready',
  cancelled: 'Cancelled',
}

function summarizeCartQuantities(cartItems) {
  const byMenuId = {}
  for (const item of cartItems || []) {
    byMenuId[item.menuItemId] = (byMenuId[item.menuItemId] || 0) + item.quantity
  }
  return byMenuId
}

function loadSavedUiState() {
  try {
    const raw = sessionStorage.getItem(UI_STATE_STORAGE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw)
    if (parsed && typeof parsed === 'object') return parsed
  } catch {
    // Ignore malformed UI state
  }
  return null
}

function getRelatedDishes(allDishes, currentDish, limit = 4) {
  if (!currentDish || !Array.isArray(allDishes)) return []
  const complementaryByCategory = {
    Starters: ['Mains', 'Drinks', 'Starters'],
    Mains: ['Drinks', 'Starters', 'Dessert', 'Mains'],
    Drinks: ['Dessert', 'Starters', 'Mains', 'Drinks'],
    Dessert: ['Drinks', 'Dessert', 'Starters'],
  }
  const preferredOrder = complementaryByCategory[currentDish.category] || ['Mains', 'Drinks', 'Starters', 'Dessert']

  return allDishes
    .filter((item) => item.id !== currentDish.id && item.available !== false)
    .map((item) => {
      let score = 0
      const catRank = preferredOrder.indexOf(item.category)
      score += catRank !== -1 ? (preferredOrder.length - catRank) * 10 : 0
      if (item.category === currentDish.category && item.subcategory === currentDish.subcategory) {
        score += 14
      }
      if (currentDish.veg && item.veg) score += 8
      if ((item.menuBadges || []).length > 0) score += 4
      return { item, score }
    })
    .sort((a, b) => b.score - a.score || a.item.displayOrder - b.item.displayOrder)
    .slice(0, limit)
    .map((entry) => entry.item)
}

function buildDefaultSelections(dish) {
  const next = {}
  for (const group of dish?.customizationGroups || []) {
    const { minSelect } = getGroupLimits(group)
    if ((group.required || minSelect > 0) && group.options?.length > 0) {
      const count = Math.min(Math.max(minSelect, 1), group.options.length)
      next[group.id] = group.options.slice(0, count).map((o) => o.id)
    } else {
      next[group.id] = []
    }
  }
  return next
}

function buildSelectionsFromCartItem(dish, selectedOptions) {
  const next = {}
  for (const group of dish?.customizationGroups || []) {
    next[group.id] = []
  }
  for (const opt of selectedOptions || []) {
    if (!next[opt.groupId]) next[opt.groupId] = []
    if (!next[opt.groupId].includes(opt.optionId)) {
      next[opt.groupId].push(opt.optionId)
    }
  }
  return next
}

function matchesDietaryFilter(dish, filterId) {
  if (filterId === 'all') return true
  const tags = (dish.dietaryTags || []).map((t) => t.toLowerCase())
  if (filterId === 'veg') return Boolean(dish.veg)
  if (filterId === 'vegan') return tags.some((t) => t.includes('vegan'))
  if (filterId === 'gf') return tags.some((t) => t.includes('gluten'))
  if (filterId === 'jain') return tags.some((t) => t.includes('jain'))
  return true
}

function App() {
  const initialUi = useMemo(() => loadSavedUiState(), [])
  const hasRestoredActiveScreen =
    Boolean(initialUi?.screen) &&
    ['menu', 'cart', 'status'].includes(initialUi.screen) &&
    Boolean(localStorage.getItem(SESSION_STORAGE_KEY))

  const [screen, setScreen] = useState(() => (hasRestoredActiveScreen ? initialUi.screen : 'welcome'))
  const [sessionId, setSessionId] = useState(() => localStorage.getItem(SESSION_STORAGE_KEY) || '')
  const [name, setName] = useState('')
  const [orderType, setOrderType] = useState('Dine-in')

  const [dishes, setDishes] = useState([])
  const [categories, setCategories] = useState(['All'])
  const [subcategoriesByCategory, setSubcategoriesByCategory] = useState({})
  const [menuLoading, setMenuLoading] = useState(true)
  const [menuError, setMenuError] = useState('')

  const [category, setCategory] = useState(() => initialUi?.category || 'All')
  const [subCategory, setSubCategory] = useState(() => initialUi?.subCategory || 'All Mains')
  const [dietaryFilter, setDietaryFilter] = useState(() => initialUi?.dietaryFilter || 'all')
  const [searchOpen, setSearchOpen] = useState(false)
  const [search, setSearch] = useState(() => initialUi?.search || '')

  const [cartItems, setCartItems] = useState([])
  const [serverCartTotals, setServerCartTotals] = useState(EMPTY_CART_TOTALS)
  const [promoInput, setPromoInput] = useState('')
  const [promoBusy, setPromoBusy] = useState(false)
  const [selectedDish, setSelectedDish] = useState(null)
  const [detailClosing, setDetailClosing] = useState(false)
  const [editingCartItemId, setEditingCartItemId] = useState(null)
  const [returnScreenAfterDetail, setReturnScreenAfterDetail] = useState('menu')

  const [detailSelections, setDetailSelections] = useState(() => initialUi?.detailSelections || {})
  const [detailInstructions, setDetailInstructions] = useState(
    () => initialUi?.detailInstructions || '',
  )
  const [detailQuantity, setDetailQuantity] = useState(() => initialUi?.detailQuantity || 1)
  const [addingDetail, setAddingDetail] = useState(false)
  const [expandedSections, setExpandedSections] = useState({
    ingredients: true,
    nutrition: false,
  })

  const [submittingSession, setSubmittingSession] = useState(false)
  const [placingOrder, setPlacingOrder] = useState(false)
  const [kitchenBusy, setKitchenBusy] = useState(false)
  const [cancelSheet, setCancelSheet] = useState(null)
  const [pendingItemIds, setPendingItemIds] = useState({})
  const [cartPulse, setCartPulse] = useState(false)
  const [feedbackToast, setFeedbackToast] = useState('')
  const [actionError, setActionError] = useState('')
  const [activeOrder, setActiveOrder] = useState(null)

  const menuScrollYRef = useRef(0)
  const prevScreenRef = useRef(screen)
  const prevSelectedDishIdRef = useRef(null)
  const detailCloseTimerRef = useRef(null)
  const toastTimerRef = useRef(null)
  const cartPulseTimerRef = useRef(null)
  const desktopSearchRef = useRef(null)
  const groupRefs = useRef({})
  const restoredDetailRef = useRef(false)

  useEffect(() => {
    if (screen !== 'welcome') return undefined
    const t = setTimeout(() => setScreen('order'), 2400)
    return () => clearTimeout(t)
  }, [screen])

  // Persist active navigation screen, filters, and detail draft in sessionStorage for seamless refresh
  useEffect(() => {
    if (screen === 'welcome') return
    try {
      sessionStorage.setItem(
        UI_STATE_STORAGE_KEY,
        JSON.stringify({
          screen,
          category,
          subCategory,
          dietaryFilter,
          search,
          selectedDishId: editingCartItemId === null ? selectedDish?.id || null : null,
          detailSelections: selectedDish && editingCartItemId === null ? detailSelections : undefined,
          detailInstructions:
            selectedDish && editingCartItemId === null ? detailInstructions : undefined,
          detailQuantity: selectedDish && editingCartItemId === null ? detailQuantity : undefined,
        }),
      )
    } catch {
      // Ignore storage quota errors
    }
  }, [
    screen,
    category,
    subCategory,
    dietaryFilter,
    search,
    selectedDish,
    editingCartItemId,
    detailSelections,
    detailInstructions,
    detailQuantity,
  ])

  // Preserve menu scroll position when returning from dish detail; reset scroll on other view transitions
  useEffect(() => {
    const currentDishId = selectedDish?.id || null
    const wasViewingDetail = prevSelectedDishIdRef.current !== null
    const prevScreen = prevScreenRef.current

    if (currentDishId !== null) {
      window.scrollTo(0, 0)
    } else if (wasViewingDetail && screen === 'menu') {
      const savedY = menuScrollYRef.current
      requestAnimationFrame(() => window.scrollTo(0, savedY))
    } else if (prevScreen !== screen) {
      window.scrollTo(0, 0)
    }

    prevScreenRef.current = screen
    prevSelectedDishIdRef.current = currentDishId
  }, [screen, selectedDish?.id])

  useEffect(() => {
    return () => {
      clearTimeout(detailCloseTimerRef.current)
      clearTimeout(toastTimerRef.current)
      clearTimeout(cartPulseTimerRef.current)
    }
  }, [])

  const showCartFeedback = useCallback((message) => {
    clearTimeout(toastTimerRef.current)
    clearTimeout(cartPulseTimerRef.current)
    setFeedbackToast(message)
    setCartPulse(true)
    cartPulseTimerRef.current = setTimeout(() => setCartPulse(false), 450)
    toastTimerRef.current = setTimeout(() => setFeedbackToast(''), 2200)
  }, [])

  const applyCartSummary = useCallback((cartSummary) => {
    setCartItems(cartSummary?.items || [])
    setServerCartTotals({
      itemCount: cartSummary?.itemCount || 0,
      subtotal: cartSummary?.subtotal || 0,
      promoCode: cartSummary?.promoCode || null,
      promoLabel: cartSummary?.promoLabel || null,
      discountRate: cartSummary?.discountRate || 0,
      discountAmount: cartSummary?.discountAmount || 0,
      taxableSubtotal: cartSummary?.taxableSubtotal || 0,
      taxRate: cartSummary?.taxRate ?? 0.05,
      taxAmount: cartSummary?.taxAmount || 0,
      totalAmount: cartSummary?.totalAmount || 0,
    })
  }, [])

  const applyMenuData = useCallback(
    (data) => {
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

      if (!restoredDetailRef.current && loadedDishes.length > 0) {
        restoredDetailRef.current = true
        if (hasRestoredActiveScreen && initialUi?.selectedDishId) {
          const dish = loadedDishes.find((d) => d.id === initialUi.selectedDishId)
          if (dish) {
            setSelectedDish(dish)
            const initialExpanded = { ingredients: true, nutrition: false }
            for (const grp of dish.customizationGroups || []) {
              initialExpanded[grp.id] = true
            }
            setExpandedSections(initialExpanded)
            setDetailSelections(
              initialUi.detailSelections && Object.keys(initialUi.detailSelections).length > 0
                ? initialUi.detailSelections
                : buildDefaultSelections(dish),
            )
            setDetailInstructions(initialUi.detailInstructions || '')
            setDetailQuantity(
              Number.isInteger(initialUi.detailQuantity) &&
                initialUi.detailQuantity >= 1 &&
                initialUi.detailQuantity <= 99
                ? initialUi.detailQuantity
                : 1,
            )
          }
        }
      }
    },
    [hasRestoredActiveScreen, initialUi],
  )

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
          if (hasRestoredActiveScreen) {
            setScreen('order')
          }
        }
      }
    }

    restore()
    return () => {
      cancelled = true
    }
  }, [applyCartSummary, hasRestoredActiveScreen])

  // Poll live order status when viewing the status screen
  useEffect(() => {
    if (screen !== 'status' || !activeOrder?.id || !sessionId) return
    let cancelled = false
    const lastStatus = activeOrder.status

    async function refreshOrder() {
      try {
        const updated = await fetchOrderById(sessionId, activeOrder.id)
        if (!cancelled) {
          if (lastStatus !== 'ready' && updated.status === 'ready') {
            showCartFeedback(`Order ${updated.orderNumber} is Ready for Table!`)
          }
          setActiveOrder(updated)
        }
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
  }, [screen, activeOrder?.id, activeOrder?.status, sessionId, showCartFeedback])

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
        const matchDiet = matchesDietaryFilter(d, dietaryFilter)
        const matchSearch = matchesMenuSearch(d, search)
        return matchCat && matchSub && matchDiet && matchSearch
      }),
    [dishes, category, activeSubcategories.length, subCategory, dietaryFilter, search],
  )

  const relatedDishes = useMemo(
    () => getRelatedDishes(dishes, selectedDish),
    [dishes, selectedDish],
  )

  const isFiltered =
    Boolean(search.trim()) ||
    category !== 'All' ||
    dietaryFilter !== 'all' ||
    (activeSubcategories.length > 0 && subCategory !== `All ${category}`)

  const menuTransitionKey = `${category}|${subCategory}|${dietaryFilter}`

  function openDishDetail(dish, cartItemToEdit = null, { fromDetail = false } = {}) {
    clearTimeout(detailCloseTimerRef.current)
    setDetailClosing(false)
    setActionError('')
    if (!cartItemToEdit && !fromDetail && screen === 'menu') {
      menuScrollYRef.current = window.scrollY
    }
    setSelectedDish(dish)
    const initialExpanded = { ingredients: true, nutrition: false }
    for (const grp of dish.customizationGroups || []) {
      initialExpanded[grp.id] = true
    }
    setExpandedSections(initialExpanded)

    if (cartItemToEdit) {
      setEditingCartItemId(cartItemToEdit.id)
      setReturnScreenAfterDetail('cart')
      setDetailSelections(buildSelectionsFromCartItem(dish, cartItemToEdit.selectedOptions))
      setDetailInstructions(cartItemToEdit.specialInstructions || '')
      setDetailQuantity(cartItemToEdit.quantity || 1)
    } else {
      setEditingCartItemId(null)
      setReturnScreenAfterDetail('menu')
      setDetailSelections(buildDefaultSelections(dish))
      setDetailInstructions('')
      setDetailQuantity(1)
    }
  }

  const closeDishDetail = useCallback(
    ({ immediate = false } = {}) => {
      if (!selectedDish || detailClosing) return
      const finishClose = () => {
        setSelectedDish(null)
        setEditingCartItemId(null)
        setDetailClosing(false)
        if (returnScreenAfterDetail === 'cart') {
          setScreen('cart')
        }
      }
      if (immediate) {
        clearTimeout(detailCloseTimerRef.current)
        finishClose()
        return
      }
      setDetailClosing(true)
      clearTimeout(detailCloseTimerRef.current)
      detailCloseTimerRef.current = setTimeout(finishClose, 160)
    },
    [selectedDish, detailClosing, returnScreenAfterDetail],
  )

  useEffect(() => {
    if (!cancelSheet || cancelSheet.step === 'requesting') return undefined
    function onKeyDown(e) {
      if (e.key === 'Escape') setCancelSheet(null)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [cancelSheet])

  useEffect(() => {
    if (!selectedDish) return undefined
    function handleKeyDown(e) {
      if (e.key === 'Escape') {
        closeDishDetail()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [selectedDish, closeDishDetail])

  function toggleSection(sectionKey) {
    setExpandedSections((prev) => ({ ...prev, [sectionKey]: !prev[sectionKey] }))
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
    if (pendingItemIds[id]) return
    const dish = dishes.find((d) => d.id === id)
    if (dish && dish.available === false) return
    setActionError('')
    setPendingItemIds((prev) => ({ ...prev, [id]: true }))
    try {
      const sid = await ensureSession()
      const cartSummary = await addCartItem(sid, id, 1)
      applyCartSummary(cartSummary)
      showCartFeedback(`Added ${dish?.name || 'item'} to order`)
    } catch (err) {
      setActionError(err.message || 'Could not update cart.')
    } finally {
      setPendingItemIds((prev) => ({ ...prev, [id]: false }))
    }
  }

  async function remove(id) {
    if (pendingItemIds[id]) return
    setActionError('')
    const matchingRows = cartItems.filter((item) => item.menuItemId === id)
    if (matchingRows.length === 0) return
    const targetRow =
      matchingRows.find((item) => item.configKey === 'default') ||
      matchingRows[matchingRows.length - 1]
    const nextQty = targetRow.quantity - 1
    setPendingItemIds((prev) => ({ ...prev, [id]: true }))
    try {
      const sid = await ensureSession()
      const cartSummary = await updateCartLineItemQuantity(sid, targetRow.id, nextQty)
      applyCartSummary(cartSummary)
    } catch (err) {
      setActionError(err.message || 'Could not update cart.')
    } finally {
      setPendingItemIds((prev) => ({ ...prev, [id]: false }))
    }
  }

  async function updateLineItem(cartItemId, nextQty) {
    const key = `cart-${cartItemId}`
    if (pendingItemIds[key]) return
    setActionError('')
    setPendingItemIds((prev) => ({ ...prev, [key]: true }))
    try {
      const sid = await ensureSession()
      const cartSummary = await updateCartLineItemQuantity(sid, cartItemId, nextQty)
      applyCartSummary(cartSummary)
    } catch (err) {
      setActionError(err.message || 'Could not update cart.')
    } finally {
      setPendingItemIds((prev) => ({ ...prev, [key]: false }))
    }
  }

  async function handleSubmitDetailToCart() {
    if (!selectedDish || addingDetail || selectedDish.available === false) return
    setActionError('')

    if (!Number.isInteger(detailQuantity) || detailQuantity < 1 || detailQuantity > 99) {
      setActionError('Quantity must be between 1 and 99.')
      return
    }

    const selectedOptions = []
    for (const group of selectedDish.customizationGroups || []) {
      const chosenIds = detailSelections[group.id] || []
      const { minSelect, maxSelect } = getGroupLimits(group)
      if (chosenIds.length < minSelect) {
        setExpandedSections((prev) => ({ ...prev, [group.id]: true }))
        groupRefs.current[group.id]?.scrollIntoView({ behavior: 'smooth', block: 'center' })
        setActionError(
          `Please select at least ${minSelect} option${minSelect === 1 ? '' : 's'} for ${group.title}.`,
        )
        return
      }
      if (chosenIds.length > maxSelect) {
        setExpandedSections((prev) => ({ ...prev, [group.id]: true }))
        groupRefs.current[group.id]?.scrollIntoView({ behavior: 'smooth', block: 'center' })
        setActionError(
          `You can select at most ${maxSelect} option${maxSelect === 1 ? '' : 's'} for ${group.title}.`,
        )
        return
      }
      for (const optId of chosenIds) {
        selectedOptions.push({ groupId: group.id, optionId: optId })
      }
    }

    const savedDishName = selectedDish.name
    const isEditing = editingCartItemId !== null
    setAddingDetail(true)
    try {
      const sid = await ensureSession()
      let cartSummary
      if (isEditing) {
        cartSummary = await updateCartLineItem(sid, editingCartItemId, {
          quantity: detailQuantity,
          selectedOptions,
          specialInstructions: detailInstructions,
        })
      } else {
        cartSummary = await addCartItem(sid, selectedDish.id, detailQuantity, {
          selectedOptions,
          specialInstructions: detailInstructions,
        })
      }
      applyCartSummary(cartSummary)
      showCartFeedback(
        isEditing ? `Updated ${savedDishName}` : `Added ${savedDishName} to order`,
      )
      closeDishDetail()
    } catch (err) {
      setActionError(err.message || 'Could not save item to order.')
    } finally {
      setAddingDetail(false)
    }
  }

  function toggleDetailOption(group, optionId) {
    setActionError('')
    setDetailSelections((prev) => {
      const current = prev[group.id] || []
      if (group.type === 'single') {
        return { ...prev, [group.id]: [optionId] }
      }
      const exists = current.includes(optionId)
      if (exists) {
        return { ...prev, [group.id]: current.filter((id) => id !== optionId) }
      }
      const { maxSelect } = getGroupLimits(group)
      if (current.length >= maxSelect) {
        return prev
      }
      return { ...prev, [group.id]: [...current, optionId] }
    })
  }

  async function handleApplyPromo(codeOverride) {
    const code = (typeof codeOverride === 'string' ? codeOverride : promoInput).trim()
    if (!code || promoBusy) return
    setPromoBusy(true)
    setActionError('')
    try {
      const sid = await ensureSession()
      const cartSummary = await applyPromoCode(sid, code)
      applyCartSummary(cartSummary)
      setPromoInput('')
      showCartFeedback(`Promo ${cartSummary.promoCode} applied`)
    } catch (err) {
      setActionError(err.message || 'Could not apply promo code.')
    } finally {
      setPromoBusy(false)
    }
  }

  async function handleRemovePromo() {
    if (promoBusy) return
    setPromoBusy(true)
    setActionError('')
    try {
      const sid = await ensureSession()
      const cartSummary = await removePromoCode(sid)
      applyCartSummary(cartSummary)
    } catch (err) {
      setActionError(err.message || 'Could not remove promo code.')
    } finally {
      setPromoBusy(false)
    }
  }

  async function handleKitchenAction(action, itemId) {
    if (!activeOrder?.id || kitchenBusy) return
    setKitchenBusy(true)
    setActionError('')
    try {
      const updated = await updateOrderKitchen(activeOrder.id, { action, itemId })
      setActiveOrder(updated)
      if (action === 'notify_server') {
        showCartFeedback(`Staff notified for ${updated.tableNumber || 'your order'}`)
      } else if (action === 'mark_ready') {
        showCartFeedback(`Order ${updated.orderNumber} is Ready for Table`)
      }
    } catch (err) {
      setActionError(err.message || 'Could not update kitchen status.')
    } finally {
      setKitchenBusy(false)
    }
  }

  async function handleConfirmOrderReceived() {
    if (!activeOrder?.id || kitchenBusy) return
    setKitchenBusy(true)
    setActionError('')
    try {
      const updated = await updateOrderStatus(activeOrder.id, 'completed')
      setActiveOrder(updated)
      showCartFeedback(`Order ${updated.orderNumber} marked received — enjoy your meal!`)
    } catch (err) {
      setActionError(err.message || 'Could not confirm delivery.')
    } finally {
      setKitchenBusy(false)
    }
  }

  async function handleConfirmCancelOrder() {
    if (!activeOrder?.id || kitchenBusy) return
    setActionError('')
    setCancelSheet({ step: 'requesting' })
    setKitchenBusy(true)
    try {
      const sid = await ensureSession()
      const [result] = await Promise.all([
        cancelOrder(sid, activeOrder.id),
        new Promise((resolve) => setTimeout(resolve, 450)),
      ])
      if (result.order) {
        setActiveOrder(result.order)
      }
      setCancelSheet({ step: 'result', outcome: result.outcome, result })
    } catch (err) {
      setActionError(err.message || 'Could not process cancellation request.')
      setCancelSheet(null)
    } finally {
      setKitchenBusy(false)
    }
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
      setServerCartTotals(EMPTY_CART_TOTALS)
      setPromoInput('')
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

  if (selectedDish) {
    const groups = selectedDish.customizationGroups || []
    const requiredGroups = groups.filter((g) => g.required || getGroupLimits(g).minSelect > 0)
    const optionalGroups = groups.filter((g) => !g.required && getGroupLimits(g).minSelect === 0)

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
    const dietaryTags = selectedDish.dietaryTags || []
    const allergens = selectedDish.allergens || []
    const menuBadges = selectedDish.menuBadges || []
    const isVeganDish = dietaryTags.some((t) => t.toLowerCase() === 'vegan')

    return (
      <>
        <header className="topbar">
          <div className="topbar-inner">
            <button
              className="topbar-title-btn"
              onClick={() => closeDishDetail()}
              aria-label="Back to menu"
            >
              <h1>{editingCartItemId ? 'Edit Item' : 'Menu'}</h1>
            </button>
            <button
              className="search-icon"
              aria-label="Search menu"
              onClick={() => {
                closeDishDetail({ immediate: true })
                setScreen('menu')
                if (typeof window !== 'undefined' && window.innerWidth < 700) {
                  setSearchOpen(true)
                } else {
                  requestAnimationFrame(() => desktopSearchRef.current?.focus())
                }
              }}
            >
              <span className="material-symbols-outlined">search</span>
            </button>
          </div>
        </header>

        <main className={`detail-page ${detailClosing ? 'closing' : ''}`}>
          <div className="detail-layout">
            <div className="detail-left">
              <div className="detail-hero">
                <img className="detail-image" src={selectedDish.image} alt={selectedDish.name} />
                <button
                  className="detail-back-fab"
                  onClick={() => closeDishDetail()}
                  aria-label="Go back"
                >
                  <span className="material-symbols-outlined">chevron_left</span>
                </button>
              </div>

              <section className="detail-panel">
                <div className="detail-top-meta">
                  <div className="diet-label">
                    <span className={`diet-dot ${selectedDish.veg ? 'veg' : 'nonveg'}`} />
                    {isVeganDish ? 'VEGAN' : selectedDish.veg ? 'VEGETARIAN' : 'NON-VEGETARIAN'}
                  </div>
                  {menuBadges.length > 0 && (
                    <div className="detail-badges">
                      {menuBadges.map((b) => (
                        <span
                          key={b}
                          className={`menu-badge ${b.toLowerCase() === 'favourite' ? 'fav' : 'new'}`}
                        >
                          {b === 'Favourite' ? '★ Nutcracker Favourite' : b}
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                <h1>{selectedDish.name}</h1>

                <div className="detail-taxonomy">
                  <span>
                    {selectedDish.category}
                    {selectedDish.subcategory ? ` · ${selectedDish.subcategory}` : ''}
                  </span>
                  {selectedDish.spiceLevel && (
                    <span className="spice-pill">Spice: {selectedDish.spiceLevel}</span>
                  )}
                </div>

                <div className="detail-price-row">
                  <strong className="detail-price">{formatInr(selectedDish.price)}</strong>
                  <span className="detail-serving">· {selectedDish.servingInfo || 'Serves 1'}</span>
                  <span className="detail-gst">· Excl. 5% GST</span>
                </div>

                <p className="detail-description">
                  {selectedDish.detailedDescription || selectedDish.description}
                </p>

                {selectedDish.chefNote && (
                  <div className="detail-chef-note">
                    <span className="material-symbols-outlined">restaurant</span>
                    <span>{selectedDish.chefNote}</span>
                  </div>
                )}
              </section>
            </div>

            <div className="detail-right">

          {featuredIngredients.length > 0 && (
            <section className="detail-section">
              <button
                type="button"
                className="detail-section-toggle"
                onClick={() => toggleSection('ingredients')}
                aria-expanded={expandedSections.ingredients}
              >
                <h2>Main Ingredients ({featuredIngredients.length})</h2>
                <span className="material-symbols-outlined">
                  {expandedSections.ingredients ? 'expand_less' : 'expand_more'}
                </span>
              </button>
              {expandedSections.ingredients && (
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
              )}
            </section>
          )}

          <section className="detail-section">
            <button
              type="button"
              className="detail-section-toggle"
              onClick={() => toggleSection('nutrition')}
              aria-expanded={expandedSections.nutrition}
            >
              <h2>Dietary, Allergens &amp; Nutrition</h2>
              <span className="material-symbols-outlined">
                {expandedSections.nutrition ? 'expand_less' : 'expand_more'}
              </span>
            </button>
            {expandedSections.nutrition && (
              <div className="nutrition-card">
                {dietaryTags.length > 0 && (
                  <div className="meta-row">
                    <small>Dietary</small>
                    <div className="meta-chips">
                      {dietaryTags.map((tag) => (
                        <span key={tag} className="meta-chip">
                          {tag}
                        </span>
                      ))}
                    </div>
                  </div>
                )}
                <div className="meta-row">
                  <small>Allergens</small>
                  <div className="meta-chips">
                    {allergens.length > 0 ? (
                      allergens.map((a) => (
                        <span key={a} className="meta-chip allergen">
                          {a}
                        </span>
                      ))
                    ) : (
                      <span className="meta-muted">None listed from published ingredients</span>
                    )}
                  </div>
                </div>
                <div className="meta-row">
                  <small>Calories &amp; Prep Time</small>
                  <span className="meta-muted">
                    {selectedDish.calories || selectedDish.prepTime
                      ? `${selectedDish.calories || 'Calories unavailable'} · ${selectedDish.prepTime || 'Prep time unavailable'}`
                      : 'Not published on The Nutcracker menu'}
                  </span>
                </div>
              </div>
            )}
          </section>

          {[...requiredGroups, ...optionalGroups].map((group) => {
            const chosenIds = detailSelections[group.id] || []
            const { minSelect, maxSelect } = getGroupLimits(group)
            const isRequired = group.required || minSelect > 0
            const isExpanded = expandedSections[group.id] !== false
            const atMax = group.type === 'multiple' && chosenIds.length >= maxSelect

            return (
              <section
                className="detail-section"
                key={group.id}
                ref={(el) => {
                  groupRefs.current[group.id] = el
                }}
              >
                <button
                  type="button"
                  className="detail-section-toggle"
                  onClick={() => toggleSection(group.id)}
                  aria-expanded={isExpanded}
                >
                  <div className="detail-group-title">
                    <h2>{group.title}</h2>
                    {!isExpanded && chosenIds.length > 0 ? (
                      <small>
                        Selected:{' '}
                        {(group.options || [])
                          .filter((o) => chosenIds.includes(o.id))
                          .map((o) => o.label)
                          .join(', ')}
                      </small>
                    ) : (
                      group.description && <small>{group.description}</small>
                    )}
                  </div>
                  <div className="detail-group-right">
                    {isRequired ? (
                      <span className="badge-required">REQUIRED</span>
                    ) : (
                      <span className="badge-optional">
                        {group.type === 'multiple'
                          ? `${chosenIds.length}/${maxSelect} selected`
                          : 'Optional'}
                      </span>
                    )}
                    <span className="material-symbols-outlined">
                      {isExpanded ? 'expand_less' : 'expand_more'}
                    </span>
                  </div>
                </button>

                {isExpanded && (
                  <div className="option-list">
                    {(group.options || []).map((opt) => {
                      const selected = chosenIds.includes(opt.id)
                      const disabledOption = !selected && atMax
                      return (
                        <button
                          type="button"
                          key={opt.id}
                          disabled={disabledOption}
                          className={`option-card ${selected ? 'selected' : ''} ${disabledOption ? 'disabled' : ''}`}
                          onClick={() => toggleDetailOption(group, opt.id)}
                        >
                          <span className="option-left">
                            {group.type === 'single' ? (
                              <span className={`option-radio ${selected ? 'checked' : ''}`} />
                            ) : (
                              <span className={`option-check ${selected ? 'checked' : ''}`}>
                                {selected && (
                                  <span className="material-symbols-outlined">check</span>
                                )}
                              </span>
                            )}
                            <span className="option-text-col">
                              <span className="option-label">{opt.label}</span>
                              {opt.dietaryNote && (
                                <small className="option-subnote">{opt.dietaryNote}</small>
                              )}
                            </span>
                          </span>
                          <span className={`option-delta ${Number(opt.priceDelta) === 0 ? 'free' : ''}`}>
                            {Number(opt.priceDelta) > 0 ? `+${formatInr(opt.priceDelta)}` : 'Free'}
                          </span>
                        </button>
                      )
                    })}
                  </div>
                )}
              </section>
            )
          })}

          <section className="detail-section">
            <div className="detail-section-head">
              <h2>Special Instructions</h2>
              <small className="badge-optional">{detailInstructions.length}/300</small>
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

          {modifierDelta > 0 && (
            <div className="price-breakdown">
              <span>
                Base {formatInr(selectedDish.price)} + Customizations {formatInr(modifierDelta)}
              </span>
              <strong>{formatInr(detailUnitTotal)} each</strong>
            </div>
          )}

          {actionError && <p className="api-error">{actionError}</p>}

          {relatedDishes.length > 0 && (
            <section className="detail-section">
              <div className="detail-section-head">
                <h2>You May Also Like</h2>
                <small className="badge-optional">From our menu</small>
              </div>
              <div className="related-strip">
                {relatedDishes.map((rel) => (
                  <button
                    type="button"
                    key={rel.id}
                    className="related-card"
                    onClick={() => openDishDetail(rel, null, { fromDetail: true })}
                  >
                    <img src={rel.image} alt={rel.name} loading="lazy" />
                    <div className="related-card-body">
                      <div className="related-card-title">
                        <span className={`diet-dot ${rel.veg ? 'veg' : 'nonveg'}`} />
                        <span>{rel.name}</span>
                      </div>
                      <small>{rel.subcategory || rel.category}</small>
                      <strong>{formatInr(rel.price)}</strong>
                    </div>
                  </button>
                ))}
              </div>
            </section>
          )}
            </div>
          </div>
        </main>

        <div className={`detail-bottom-bar ${detailClosing ? 'closing' : ''}`}>
          <div className="detail-qty-stepper">
            <button
              type="button"
              onClick={() => setDetailQuantity((q) => Math.max(1, q - 1))}
              aria-label="Decrease quantity"
              disabled={detailQuantity <= 1 || selectedDish.available === false}
            >
              −
            </button>
            <span key={detailQuantity} className="qty-pop">
              {detailQuantity}
            </span>
            <button
              type="button"
              onClick={() => setDetailQuantity((q) => Math.min(99, q + 1))}
              aria-label="Increase quantity"
              disabled={detailQuantity >= 99 || selectedDish.available === false}
            >
              +
            </button>
          </div>
          <button
            type="button"
            className="detail-add-btn"
            onClick={handleSubmitDetailToCart}
            disabled={addingDetail || selectedDish.available === false}
          >
            <span>
              {selectedDish.available === false
                ? 'Currently Unavailable'
                : addingDetail
                  ? 'Saving...'
                  : editingCartItemId !== null
                    ? 'Update Item'
                    : 'Add to Order'}
            </span>
            <strong>{formatInr(detailOrderTotal)}</strong>
          </button>
        </div>
      </>
    )
  }

  if (screen === 'cart')
    return (
      <>
        <header className="topbar">
          <div className="topbar-inner topbar-left-group">
            <button className="back" onClick={() => setScreen('menu')}>
              ‹
            </button>
            <h1>Your Order</h1>
          </div>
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
              <div className="order-name-field">
                <label htmlFor="order-summary-name">Order Name</label>
                <input
                  id="order-summary-name"
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="What's your name for the order?"
                  maxLength={80}
                />
              </div>

              {cartItems.map((item) => {
                const dishImage = resolveDishImage(item)
                const optionsSummary = (item.selectedOptions || []).map((o) => o.label).join(' · ')
                const matchingDish = dishes.find((d) => d.id === item.menuItemId)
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
                      <div className="cart-row-controls">
                        <Stepper
                          quantity={item.quantity}
                          minus={() => updateLineItem(item.id, item.quantity - 1)}
                          plus={() => updateLineItem(item.id, item.quantity + 1)}
                          disabled={Boolean(pendingItemIds[`cart-${item.id}`])}
                        />
                        {matchingDish && (
                          <button
                            type="button"
                            className="cart-edit-btn"
                            onClick={() => openDishDetail(matchingDish, item)}
                          >
                            Edit
                          </button>
                        )}
                      </div>
                    </div>
                    <strong>{formatInr(item.lineTotal)}</strong>
                  </div>
                )
              })}

              {serverCartTotals.promoCode ? (
                <div className="promo-applied-card">
                  <div className="promo-applied-left">
                    <div className="promo-check-badge">
                      <span className="material-symbols-outlined">check_circle</span>
                    </div>
                    <div className="promo-applied-copy">
                      <div className="promo-code-row">
                        <span className="promo-code-pill">{serverCartTotals.promoCode}</span>
                        <small>Applied</small>
                      </div>
                      <p>{serverCartTotals.promoLabel}</p>
                    </div>
                  </div>
                  <button
                    type="button"
                    className="promo-remove-btn"
                    onClick={handleRemovePromo}
                    disabled={promoBusy}
                  >
                    Remove
                  </button>
                </div>
              ) : (
                <div className="promo-entry-card">
                  <form
                    className="promo-input-row"
                    onSubmit={(e) => {
                      e.preventDefault()
                      handleApplyPromo()
                    }}
                  >
                    <input
                      type="text"
                      value={promoInput}
                      onChange={(e) => setPromoInput(e.target.value)}
                      placeholder="Promo code (e.g. HARVEST15)"
                      aria-label="Promo code"
                      maxLength={24}
                    />
                    <button
                      type="submit"
                      className="promo-apply-btn"
                      disabled={!promoInput.trim() || promoBusy}
                    >
                      {promoBusy ? 'Applying...' : 'Apply'}
                    </button>
                  </form>
                  <div className="promo-suggestions">
                    <span>Available:</span>
                    <button
                      type="button"
                      className="promo-chip"
                      onClick={() => handleApplyPromo('HARVEST15')}
                      disabled={promoBusy}
                    >
                      HARVEST15 (15% off)
                    </button>
                    <button
                      type="button"
                      className="promo-chip"
                      onClick={() => handleApplyPromo('FORAGE10')}
                      disabled={promoBusy}
                    >
                      FORAGE10 (10% off)
                    </button>
                  </div>
                </div>
              )}

              <section className="bill-summary-card" aria-label="Order price breakdown">
                <div className="bill-row">
                  <span>Subtotal</span>
                  <span>{formatInr(serverCartTotals.subtotal)}</span>
                </div>
                {serverCartTotals.discountAmount > 0 && (
                  <div className="bill-row bill-discount">
                    <span>
                      Promo Discount ({serverCartTotals.promoCode} ·{' '}
                      {Math.round((serverCartTotals.discountRate || 0) * 100)}%)
                    </span>
                    <span>−{formatInr(serverCartTotals.discountAmount)}</span>
                  </div>
                )}
                <div className="bill-row">
                  <span>GST ({Math.round((serverCartTotals.taxRate ?? 0.05) * 100)}%)</span>
                  <span>{formatInr(serverCartTotals.taxAmount)}</span>
                </div>
                <div className="bill-divider" />
                <div className="bill-total-row">
                  <div className="bill-total-label">
                    <strong>Total</strong>
                    {serverCartTotals.discountAmount > 0 && (
                      <span className="bill-savings-pill">
                        You saved {formatInr(serverCartTotals.discountAmount)}
                      </span>
                    )}
                  </div>
                  <strong>{formatInr(total)}</strong>
                </div>
              </section>

              <button className="continue" onClick={handlePlaceOrder} disabled={placingOrder}>
                <span>
                  {placingOrder ? 'Placing order...' : `Place Order · ${formatInr(total)}`}
                </span>
                <span>→</span>
              </button>
            </>
          )}
        </main>
        <CartToast message={feedbackToast} />
        <BottomNav
          active="cart"
          count={count}
          total={total}
          pulse={cartPulse}
          onMenu={() => setScreen('menu')}
          onCart={() => setScreen('cart')}
          onStatus={() => setScreen('status')}
        />
      </>
    )

  if (screen === 'status') {
    const displayName = activeOrder?.customerName || name
    const orderStatus = activeOrder?.status || 'received'
    const etaBase = Number(activeOrder?.estimatedPrepMinutes || 14)
    const etaLabel =
      orderStatus === 'ready' || orderStatus === 'completed'
        ? 'Ready now'
        : orderStatus === 'cancelled'
          ? 'Cancelled'
          : `${Math.max(5, etaBase - 3)} - ${etaBase} min`

    const step1Done = Boolean(activeOrder)
    const step2Active = orderStatus === 'preparing'
    const step2Done = orderStatus === 'ready' || orderStatus === 'completed'
    const step3Done = orderStatus === 'ready' || orderStatus === 'completed'

    return (
      <>
        <header className="topbar">
          <div className="topbar-inner">
            <div className="topbar-left-group" style={{ display: 'flex', alignItems: 'center' }}>
              <button className="back" onClick={() => setScreen('menu')}>
                ‹
              </button>
              <h1>Tracking</h1>
            </div>
            {activeOrder && (
              <span className="tracking-table-pill">
                {activeOrder.tableNumber || activeOrder.orderType}
              </span>
            )}
          </div>
        </header>
        <main className="tracking-page">
          {actionError && <p className="api-error">{actionError}</p>}
          {!activeOrder ? (
            <div className="status-page status-empty">
              <span className="material-symbols-outlined status-icon">restaurant</span>
              <h2>No order placed yet{displayName ? `, ${displayName}` : ''}.</h2>
              <p>Add dishes from the menu and place your order to track it here.</p>
              <div className="status-pill">No active order</div>
              <button className="continue" onClick={() => setScreen('menu')}>
                <span>Back to menu</span>
                <span>→</span>
              </button>
            </div>
          ) : (
            <div className="tracking-stack">
              {step3Done && (
                <section className="ready-table-banner" role="status" aria-live="polite">
                  <div className="ready-table-head">
                    <div className="ready-table-icon">
                      <span className="material-symbols-outlined">notifications_active</span>
                    </div>
                    <div className="ready-table-copy">
                      <span className="ready-table-kicker">
                        {orderStatus === 'completed' ? 'SERVED & COMPLETED' : 'READY FOR TABLE'}
                      </span>
                      <h2>
                        {activeOrder.orderType === 'Takeaway'
                          ? 'Your order is ready for pickup!'
                          : 'Your order is ready for your table!'}
                      </h2>
                      <p>
                        {orderStatus === 'completed'
                          ? `Confirmed received for Order ${activeOrder.orderNumber}. Enjoy your meal at Forage & Leaf!`
                          : activeOrder.orderType === 'Takeaway'
                            ? `Order ${activeOrder.orderNumber} is freshly packed and waiting at ${activeOrder.tableNumber || 'Takeaway Counter'}.`
                            : `Order ${activeOrder.orderNumber} is freshly plated and coming to ${activeOrder.tableNumber || 'your table'} now.`}
                      </p>
                    </div>
                  </div>
                  <div className="ready-table-badges">
                    <span>Order {activeOrder.orderNumber}</span>
                    <span>{activeOrder.tableNumber || activeOrder.orderType}</span>
                    <span>{activeOrder.orderType}</span>
                  </div>
                  {orderStatus === 'ready' && (
                    <button
                      type="button"
                      className="ready-confirm-btn"
                      onClick={handleConfirmOrderReceived}
                      disabled={kitchenBusy}
                    >
                      <span>Confirm Received at Table</span>
                      <span className="material-symbols-outlined">check_circle</span>
                    </button>
                  )}
                </section>
              )}

              <section className="tracking-hero-card">
                <div className="tracking-hero-media">
                  <img src={orderHeroPhoto} alt="Forage & Leaf kitchen preparation" />
                  <div className="tracking-hero-scrim" />
                </div>
                <div className="tracking-hero-body">
                  <div
                    className={`tracking-hero-badge ${step3Done ? 'ready' : activeOrder.kitchenDelay ? 'delay' : ''}`}
                  >
                    <span className="material-symbols-outlined">
                      {activeOrder.kitchenDelay
                        ? 'timelapse'
                        : step3Done
                          ? 'check_circle'
                          : 'skillet'}
                    </span>
                  </div>
                  {activeOrder.kitchenDelay && orderStatus === 'preparing' && (
                    <span className="tracking-delay-chip">
                      <span className="material-symbols-outlined">schedule</span>
                      Extended prep
                    </span>
                  )}
                  <h2 className="tracking-eta">{etaLabel}</h2>
                  <p className="tracking-headline">
                    {orderStatus === 'received' && 'Order sent to our kitchen'}
                    {orderStatus === 'preparing' &&
                      (activeOrder.kitchenDelay
                        ? 'The kitchen is perfecting your dish'
                        : 'The chef is crafting your meal')}
                    {step3Done && 'Your order is ready for pickup / table'}
                    {orderStatus === 'cancelled' && 'This order has been cancelled'}
                  </p>
                  <p className="tracking-subcopy">
                    {orderStatus === 'received' &&
                      `Thank you${displayName ? `, ${displayName}` : ''}. Our culinary team is queuing your dishes now.`}
                    {orderStatus === 'preparing' &&
                      (activeOrder.kitchenDelay
                        ? 'Our team is giving your dishes extra care to ensure perfection. Thank you for your patience.'
                        : 'Your order is in the kitchen and being prepared fresh with care.')}
                    {step3Done &&
                      `${activeOrder.orderNumber} (${activeOrder.tableNumber || activeOrder.orderType}) is ready.`}
                    {orderStatus === 'cancelled' &&
                      'All items on this order were cancelled before completion.'}
                  </p>
                </div>
              </section>

              <section className="tracking-card" aria-label="Order progress">
                <h3 className="tracking-card-kicker">ORDER STATUS</h3>
                <div className="tracking-steps">
                  <div className={`tracking-step ${step1Done ? 'done' : ''}`}>
                    <div className="tracking-step-rail">
                      <span className="tracking-node">
                        <span className="material-symbols-outlined">check</span>
                      </span>
                      <span className={`tracking-line ${step2Active || step2Done ? 'active' : ''}`} />
                    </div>
                    <div className="tracking-step-copy">
                      <b>Order Received</b>
                      <small>{formatOrderClock(activeOrder.receivedAt || activeOrder.createdAt)}</small>
                    </div>
                  </div>

                  <div
                    className={`tracking-step ${step2Done ? 'done' : step2Active ? 'active' : 'pending'}`}
                  >
                    <div className="tracking-step-rail">
                      <span className="tracking-node">
                        {step2Done ? (
                          <span className="material-symbols-outlined">check</span>
                        ) : (
                          <span className="tracking-node-dot" />
                        )}
                      </span>
                      <span className={`tracking-line ${step3Done ? 'active' : ''}`} />
                    </div>
                    <div className="tracking-step-copy">
                      <div className="tracking-step-title-row">
                        <b>Preparing</b>
                        {activeOrder.kitchenDelay && step2Active && (
                          <span className="tracking-inline-badge">Extended Care</span>
                        )}
                      </div>
                      <small>
                        {step2Active
                          ? activeOrder.kitchenDelay
                            ? 'Taking extra time for precision plating'
                            : 'Currently in the kitchen'
                          : step2Done
                            ? `Prepared · ${formatOrderClock(activeOrder.preparingAt || activeOrder.updatedAt)}`
                            : 'Pending kitchen start'}
                      </small>
                    </div>
                  </div>

                  <div className={`tracking-step ${step3Done ? 'done' : 'pending'}`}>
                    <div className="tracking-step-rail">
                      <span className="tracking-node">
                        {step3Done ? (
                          <span className="material-symbols-outlined">check</span>
                        ) : (
                          <span className="tracking-node-dot" />
                        )}
                      </span>
                    </div>
                    <div className="tracking-step-copy">
                      <b>Ready for Table</b>
                      <small>
                        {step3Done
                          ? formatOrderClock(activeOrder.readyAt || activeOrder.updatedAt)
                          : 'Pending'}
                      </small>
                    </div>
                  </div>
                </div>
              </section>

              {activeOrder.kitchenDelay && orderStatus === 'preparing' && (
                <section className="tracking-delay-notice">
                  <div className="tracking-delay-icon">
                    <span className="material-symbols-outlined">local_bar</span>
                  </div>
                  <div className="tracking-delay-copy">
                    <strong>Complimentary House Refreshment</strong>
                    <p>
                      A seasonal botanical refreshment is on its way to{' '}
                      {activeOrder.tableNumber || 'your table'} with our compliments while we finish
                      your order.
                    </p>
                  </div>
                </section>
              )}

              <section className="tracking-card">
                <div className="tracking-order-head">
                  <div className="tracking-order-id">
                    <span className="tracking-receipt-icon">
                      <span className="material-symbols-outlined">receipt_long</span>
                    </span>
                    <div>
                      <strong>Order {activeOrder.orderNumber}</strong>
                      <small>
                        {activeOrder.orderType} · {activeOrder.itemCount}{' '}
                        {activeOrder.itemCount === 1 ? 'item' : 'items'}
                      </small>
                    </div>
                  </div>
                  <strong className="tracking-order-total">
                    {formatInr(activeOrder.totalAmount)}
                  </strong>
                </div>

                <div className="tracking-items-list">
                  {(activeOrder.items || []).map((item) => {
                    const st = item.itemStatus || 'queued'
                    const opts = (item.selectedOptions || []).map((o) => o.label).join(' · ')
                    return (
                      <div className={`tracking-item-row ${st}`} key={item.id}>
                        <div className="tracking-item-main">
                          <div className="tracking-item-title">
                            <span>
                              {item.quantity} × {item.name}
                            </span>
                            <span className={`item-status-pill ${st}`}>
                              {ITEM_STATUS_LABELS[st] || st}
                            </span>
                          </div>
                          {opts && <small className="tracking-item-opts">{opts}</small>}
                          {item.specialInstructions && (
                            <small className="tracking-item-opts">
                              Note: {item.specialInstructions}
                            </small>
                          )}
                        </div>
                        <span className="tracking-item-price">{formatInr(item.lineTotal)}</span>
                      </div>
                    )
                  })}
                </div>

                <div className="tracking-mini-totals">
                  <div>
                    <span>Subtotal</span>
                    <span>{formatInr(activeOrder.subtotal)}</span>
                  </div>
                  {Number(activeOrder.discountAmount || 0) > 0 && (
                    <div className="bill-discount">
                      <span>Discount ({activeOrder.promoCode})</span>
                      <span>−{formatInr(activeOrder.discountAmount)}</span>
                    </div>
                  )}
                  <div>
                    <span>GST (5%)</span>
                    <span>{formatInr(activeOrder.taxAmount || 0)}</span>
                  </div>
                  {activeOrder.cancellationOutcome === 'partial' &&
                    Number(activeOrder.refundAmount || 0) > 0 && (
                      <div className="bill-discount">
                        <span>Calculated Refund (Cancelled Items)</span>
                        <span>{formatInr(activeOrder.refundAmount)}</span>
                      </div>
                    )}
                  <div className="tracking-mini-final">
                    <strong>
                      {activeOrder.cancellationOutcome === 'partial'
                        ? 'Updated Order Total'
                        : 'Total Paid / Payable'}
                    </strong>
                    <strong>{formatInr(activeOrder.totalAmount)}</strong>
                  </div>
                </div>
              </section>

              <div className="tracking-actions">
                {orderStatus === 'cancelled' && (
                  <section className="refund-summary-card" aria-label="Cancellation refund calculation">
                    <div className="refund-summary-head">
                      <span>Full Refund Summary</span>
                      <span className="refund-status-pill">Calculated · Pending Settlement</span>
                    </div>
                    <div className="refund-amount-hero">
                      <small>Calculated Refund Amount</small>
                      <strong>
                        {formatInr(activeOrder.refundAmount || activeOrder.totalAmount)}
                      </strong>
                    </div>
                    <div className="tracking-mini-totals">
                      <div>
                        <span>Menu Subtotal</span>
                        <span>{formatInr(activeOrder.subtotal)}</span>
                      </div>
                      {Number(activeOrder.discountAmount || 0) > 0 && (
                        <div>
                          <span>Promo Reversed ({activeOrder.promoCode})</span>
                          <span>−{formatInr(activeOrder.discountAmount)}</span>
                        </div>
                      )}
                      <div>
                        <span>GST (5%)</span>
                        <span>{formatInr(activeOrder.taxAmount || 0)}</span>
                      </div>
                    </div>
                    <p className="refund-disclaimer">
                      Refund summary calculated from your order breakdown. No online payment gateway
                      is integrated here—please confirm settlement with restaurant staff if paid at
                      table.
                    </p>
                  </section>
                )}

                {orderStatus !== 'cancelled' && (
                  <button
                    type="button"
                    className="continue"
                    onClick={() => handleKitchenAction('notify_server')}
                    disabled={kitchenBusy || activeOrder.serverNotified}
                  >
                    <span>
                      {activeOrder.serverNotified
                        ? `Staff Notified (${activeOrder.tableNumber || 'Order'})`
                        : 'Contact Server'}
                    </span>
                    <span className="material-symbols-outlined">room_service</span>
                  </button>
                )}

                {(orderStatus === 'received' || orderStatus === 'preparing') && (
                  <button
                    type="button"
                    className="cancel-order-trigger"
                    onClick={() => setCancelSheet({ step: 'confirm' })}
                    disabled={kitchenBusy}
                  >
                    Cancel Order
                  </button>
                )}

                {step3Done && (
                  <p className="cancel-closed-note">
                    Order is ready — cancellation is no longer available.
                  </p>
                )}

                <button
                  type="button"
                  className="tracking-secondary-btn"
                  onClick={() => setScreen('menu')}
                >
                  {orderStatus === 'cancelled' ? 'Browse Menu Again' : 'Browse Menu'}
                </button>
              </div>

              <details className="kitchen-demo-drawer">
                <summary>Kitchen Status Controls (Live Demo)</summary>
                <div className="kitchen-demo-buttons">
                  <button
                    type="button"
                    className="subchip"
                    onClick={() => handleKitchenAction('start_item')}
                    disabled={kitchenBusy || orderStatus === 'ready' || orderStatus === 'cancelled'}
                  >
                    Start Prep on Next Item
                  </button>
                  <button
                    type="button"
                    className="subchip"
                    onClick={() => handleKitchenAction('start_all')}
                    disabled={kitchenBusy || orderStatus === 'ready' || orderStatus === 'cancelled'}
                  >
                    Start Prep on All Items
                  </button>
                  <button
                    type="button"
                    className="subchip"
                    onClick={() => handleKitchenAction('toggle_delay')}
                    disabled={kitchenBusy || orderStatus === 'ready' || orderStatus === 'cancelled'}
                  >
                    {activeOrder.kitchenDelay ? 'Clear Extended Prep Notice' : 'Trigger Extended Prep Notice'}
                  </button>
                  <button
                    type="button"
                    className="subchip"
                    onClick={() => handleKitchenAction('mark_ready')}
                    disabled={kitchenBusy || orderStatus === 'ready' || orderStatus === 'cancelled'}
                  >
                    Mark Ready for Table
                  </button>
                </div>
              </details>
            </div>
          )}
        </main>
        {cancelSheet && activeOrder && (
          <div
            className="cancel-sheet-backdrop"
            role="dialog"
            aria-modal="true"
            aria-label="Order cancellation"
          >
            <div className="cancel-sheet">
              <div className="cancel-sheet-handle" />
              {cancelSheet.step === 'confirm' && (
                <>
                  <div className="cancel-sheet-icon warn">
                    <span className="material-symbols-outlined">help</span>
                  </div>
                  <h3>Cancel Order {activeOrder.orderNumber}?</h3>
                  <p className="cancel-sheet-sub">
                    Are you sure you want to cancel? We will check with the kitchen to confirm
                    whether preparation has started.
                  </p>
                  <div className="cancel-sheet-items">
                    {(activeOrder.items || []).map((item) => (
                      <div className="cancel-sheet-item-row" key={item.id}>
                        <span>
                          {item.quantity} × {item.name}
                        </span>
                        <span className={`item-status-pill ${item.itemStatus || 'queued'}`}>
                          {ITEM_STATUS_LABELS[item.itemStatus || 'queued']}
                        </span>
                      </div>
                    ))}
                  </div>
                  <div className="cancel-sheet-actions">
                    <button
                      type="button"
                      className="cancel-confirm-btn"
                      onClick={handleConfirmCancelOrder}
                    >
                      Yes, Request Cancellation
                    </button>
                    <button
                      type="button"
                      className="tracking-secondary-btn"
                      onClick={() => setCancelSheet(null)}
                    >
                      Keep Order
                    </button>
                  </div>
                </>
              )}

              {cancelSheet.step === 'requesting' && (
                <>
                  <div className="cancel-sheet-icon requesting">
                    <span className="material-symbols-outlined">hourglass_top</span>
                  </div>
                  <h3>Requesting cancellation...</h3>
                  <p className="cancel-sheet-sub">
                    Checking kitchen item status before confirming cancellation.
                  </p>
                  <div className="cancel-sheet-items">
                    {(activeOrder.items || []).map((item) => (
                      <div className="cancel-sheet-item-row" key={item.id}>
                        <span>
                          {item.quantity} × {item.name}
                        </span>
                        <span className="awaiting-pill">Awaiting Kitchen</span>
                      </div>
                    ))}
                  </div>
                </>
              )}

              {cancelSheet.step === 'result' && cancelSheet.outcome === 'full' && (
                <>
                  <div className="cancel-sheet-icon success">
                    <span className="material-symbols-outlined">check_circle</span>
                  </div>
                  <h3>Order Cancelled</h3>
                  <p className="cancel-sheet-sub">
                    Your cancellation request was confirmed before kitchen preparation began.
                  </p>
                  <div className="cancel-sheet-items">
                    {(cancelSheet.result?.cancelledItems || []).map((item) => (
                      <div className="cancel-sheet-item-row cancelled" key={item.id}>
                        <span>
                          {item.quantity} × {item.name}
                        </span>
                        <span className="item-status-pill ready">Cancelled</span>
                      </div>
                    ))}
                  </div>
                  <div className="cancel-refund-box">
                    <div className="cancel-refund-row">
                      <span>Calculated Refund</span>
                      <strong>
                        {formatInr(cancelSheet.result?.refundCalculation?.refundTotal ?? 0)}
                      </strong>
                    </div>
                    <small>{cancelSheet.result?.refundCalculation?.note}</small>
                  </div>
                  <div className="cancel-sheet-actions">
                    <button
                      type="button"
                      className="continue"
                      onClick={() => {
                        setCancelSheet(null)
                        setScreen('menu')
                      }}
                    >
                      <span>Browse Menu Again</span>
                      <span>→</span>
                    </button>
                    <button
                      type="button"
                      className="tracking-secondary-btn"
                      onClick={() => setCancelSheet(null)}
                    >
                      View Cancellation Summary
                    </button>
                  </div>
                </>
              )}

              {cancelSheet.step === 'result' && cancelSheet.outcome === 'partial' && (
                <>
                  <div className="cancel-sheet-icon warn">
                    <span className="material-symbols-outlined">info</span>
                  </div>
                  <h3>Partial Cancellation Update</h3>
                  <p className="cancel-sheet-sub">
                    Some items were already being prepared by the kitchen and could not be
                    cancelled. Eligible items were cancelled and your order total has been updated.
                  </p>
                  <div className="cancel-sheet-items">
                    {(cancelSheet.result?.cancelledItems || []).map((item) => (
                      <div className="cancel-sheet-item-row cancelled" key={`c-${item.id}`}>
                        <span>
                          {item.quantity} × {item.name}
                        </span>
                        <span className="item-status-pill ready">Cancelled</span>
                      </div>
                    ))}
                    {(cancelSheet.result?.keptItems || []).map((item) => (
                      <div className="cancel-sheet-item-row" key={`k-${item.id}`}>
                        <span>
                          {item.quantity} × {item.name}
                        </span>
                        <span className="item-status-pill preparing">Preparing · Cannot Cancel</span>
                      </div>
                    ))}
                  </div>
                  <div className="cancel-refund-box">
                    <div className="cancel-refund-row">
                      <span>Original Total</span>
                      <span>{formatInr(cancelSheet.result?.refundCalculation?.originalTotal)}</span>
                    </div>
                    <div className="cancel-refund-row bill-discount">
                      <span>Calculated Refund</span>
                      <span>
                        −{formatInr(cancelSheet.result?.refundCalculation?.refundTotal ?? 0)}
                      </span>
                    </div>
                    <div className="cancel-refund-row">
                      <strong>Updated Total (incl. GST)</strong>
                      <strong>{formatInr(cancelSheet.result?.refundCalculation?.updatedTotal)}</strong>
                    </div>
                    <small>{cancelSheet.result?.refundCalculation?.note}</small>
                  </div>
                  <div className="cancel-sheet-actions">
                    <button
                      type="button"
                      className="continue"
                      onClick={() => setCancelSheet(null)}
                    >
                      <span>Continue with Remaining Order</span>
                      <span>→</span>
                    </button>
                  </div>
                </>
              )}

              {cancelSheet.step === 'result' && cancelSheet.outcome === 'unavailable' && (
                <>
                  <div className="cancel-sheet-icon info">
                    <span className="material-symbols-outlined">skillet</span>
                  </div>
                  <h3>Cancellation Unavailable</h3>
                  <p className="cancel-sheet-sub">
                    {cancelSheet.result?.message ||
                      'This order is already being prepared in the kitchen and cannot be cancelled.'}
                  </p>
                  <div className="cancel-sheet-items">
                    {(cancelSheet.result?.keptItems || activeOrder.items || []).map((item) => (
                      <div className="cancel-sheet-item-row" key={`u-${item.id}`}>
                        <span>
                          {item.quantity} × {item.name}
                        </span>
                        <span className="item-status-pill preparing">In Preparation</span>
                      </div>
                    ))}
                  </div>
                  {activeOrder.serverNotified && (
                    <div className="server-notified-banner">
                      <span className="material-symbols-outlined">support_agent</span>
                      <span>
                        Floor staff notified for {activeOrder.tableNumber || 'your order'}.
                      </span>
                    </div>
                  )}
                  <div className="cancel-sheet-actions">
                    <button
                      type="button"
                      className="continue"
                      onClick={() => setCancelSheet(null)}
                    >
                      <span>Back to Order Tracking</span>
                      <span>→</span>
                    </button>
                    <button
                      type="button"
                      className="tracking-secondary-btn"
                      onClick={() => handleKitchenAction('notify_server')}
                      disabled={kitchenBusy || activeOrder.serverNotified}
                    >
                      {activeOrder.serverNotified
                        ? `Assistance Requested (${activeOrder.tableNumber || 'Order'})`
                        : 'Need Assistance? Speak to Server'}
                    </button>
                  </div>
                </>
              )}
            </div>
          </div>
        )}
        <CartToast message={feedbackToast} />
        <BottomNav
          active="status"
          count={count}
          total={total}
          pulse={cartPulse}
          onMenu={() => setScreen('menu')}
          onCart={() => setScreen('cart')}
          onStatus={() => setScreen('status')}
        />
      </>
    )
  }

  return (
    <>
      {searchOpen ? (
        <header className="topbar topbar-search">
          <div className="topbar-inner topbar-search-inner">
            <div className="search-pill">
              <span className="material-symbols-outlined">search</span>
              <input
                autoFocus
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    setSearch('')
                    setSearchOpen(false)
                  }
                }}
                placeholder="Search dishes or ingredients..."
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
          </div>
        </header>
      ) : (
        <header className="topbar">
          <div className="topbar-inner">
            <div className="topbar-brand">
              <h1>Menu</h1>
              <span className="topbar-subtitle">The Nutcracker · Forage &amp; Leaf</span>
            </div>
            <div className="topbar-actions">
              <div className="desktop-search-pill">
                <span className="material-symbols-outlined">search</span>
                <input
                  ref={desktopSearchRef}
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') setSearch('')
                  }}
                  placeholder="Search dishes or ingredients..."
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
                className="search-icon mobile-search-trigger"
                aria-label="Search menu"
                onClick={() => setSearchOpen(true)}
              >
                <span className="material-symbols-outlined">search</span>
              </button>
            </div>
          </div>
        </header>
      )}
      <main className="menu-page">
        <div className="menu-toolbar">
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
          <div className="diet-filter-strip">
            {DIETARY_FILTERS.map((df) => (
              <button
                key={df.id}
                type="button"
                className={`diet-filter-pill ${dietaryFilter === df.id ? 'active' : ''}`}
                onClick={() => setDietaryFilter(df.id)}
              >
                {df.label}
              </button>
            ))}
          </div>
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
          <div className="dish-list" aria-label="Loading menu" aria-busy="true">
            {Array.from({ length: 6 }, (_, idx) => (
              <div className="dish-card skeleton-card" key={idx} aria-hidden="true">
                <div className="dish-photo skeleton-shimmer" />
                <div className="dish-content">
                  <div className="skeleton-line skeleton-title skeleton-shimmer" />
                  <div className="skeleton-line skeleton-text skeleton-shimmer" />
                  <div className="skeleton-line skeleton-text short skeleton-shimmer" />
                  <div className="dish-actions">
                    <div className="skeleton-pill skeleton-shimmer" />
                    <div className="skeleton-btn skeleton-shimmer" />
                  </div>
                </div>
              </div>
            ))}
          </div>
        ) : menuError ? (
          <div className="no-results">
            <p>{menuError}</p>
            <button className="subchip" onClick={retryLoadMenu}>
              Retry
            </button>
          </div>
        ) : (
          <div className="dish-list dish-list-animated" key={menuTransitionKey}>
            {filtered.map((d) => {
              const hasCustomizations = (d.customizationGroups || []).length > 0
              const badges = d.menuBadges || []
              const tags = (d.dietaryTags || []).filter(
                (t) => t !== 'Vegetarian' && t !== 'Contains Egg',
              )
              const isUnavailable = d.available === false
              const isPending = Boolean(pendingItemIds[d.id])
              return (
                <article
                  className={`dish-card ${isUnavailable ? 'unavailable' : ''}`}
                  key={d.id}
                >
                  <button className="dish-photo" onClick={() => openDishDetail(d)}>
                    <img src={d.image} alt={d.name} />
                    {badges.length > 0 && (
                      <span
                        className={`card-badge ${badges[0].toLowerCase() === 'favourite' ? 'fav' : 'new'}`}
                      >
                        {badges[0] === 'Favourite' ? '★ Favourite' : badges[0]}
                      </span>
                    )}
                    {isUnavailable ? (
                      <span className="card-custom-tag unavailable-tag">Unavailable</span>
                    ) : (
                      hasCustomizations && (
                        <span className="card-custom-tag">Customizable</span>
                      )
                    )}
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
                      {tags.length > 0 && (
                        <div className="card-tags">
                          {tags.slice(0, 2).map((tag) => (
                            <span key={tag}>{tag}</span>
                          ))}
                        </div>
                      )}
                    </button>
                    <div className="dish-actions">
                      <button
                        type="button"
                        className="card-detail-link"
                        onClick={() => openDishDetail(d)}
                      >
                        {hasCustomizations ? 'Customize' : 'Details'}
                      </button>
                      {isUnavailable ? (
                        <button type="button" className="add-btn" disabled>
                          Unavailable
                        </button>
                      ) : cart[d.id] ? (
                        <Stepper
                          quantity={cart[d.id]}
                          minus={() => remove(d.id)}
                          plus={() => add(d.id)}
                          disabled={isPending}
                        />
                      ) : (
                        <button
                          className="add-btn"
                          onClick={() => add(d.id)}
                          disabled={isPending}
                        >
                          {isPending ? 'Adding...' : 'ADD'}
                        </button>
                      )}
                    </div>
                  </div>
                </article>
              )
            })}
            {filtered.length === 0 && (
              <div className="no-results">
                <p>No dishes match your current filters.</p>
                {isFiltered && (
                  <button
                    type="button"
                    className="subchip"
                    onClick={() => {
                      setCategory('All')
                      setSubCategory('All Mains')
                      setDietaryFilter('all')
                      setSearch('')
                    }}
                  >
                    Clear filters
                  </button>
                )}
              </div>
            )}
          </div>
        )}
      </main>
      <CartToast message={feedbackToast} />
      <BottomNav
        active="menu"
        count={count}
        total={total}
        pulse={cartPulse}
        onMenu={() => setScreen('menu')}
        onCart={() => setScreen('cart')}
        onStatus={() => setScreen('status')}
      />
    </>
  )
}

function CartToast({ message }) {
  if (!message) return null
  return (
    <div className="cart-toast" role="status" aria-live="polite">
      <span className="material-symbols-outlined">check_circle</span>
      <span>{message}</span>
    </div>
  )
}

function Stepper({ quantity, minus, plus, disabled = false }) {
  return (
    <div className="stepper">
      <button onClick={minus} aria-label="Remove one" disabled={disabled}>
        −
      </button>
      <span key={quantity} className="qty-pop">
        {quantity}
      </span>
      <button onClick={plus} aria-label="Add one" disabled={disabled || quantity >= 99}>
        ＋
      </button>
    </div>
  )
}

function BottomNav({ active, count, total, pulse = false, onMenu, onCart, onStatus }) {
  return (
    <nav className="bottom-nav">
      <button className={`nav-menu ${active === 'menu' ? 'selected' : ''}`} onClick={onMenu}>
        <span className="material-symbols-outlined">restaurant_menu</span>
        <small>Menu</small>
      </button>
      <button className={`nav-cart ${pulse ? 'cart-pulse' : ''}`} onClick={onCart}>
        <span className="nav-cart-left">
          <span className="material-symbols-outlined">shopping_bag</span>
          <b>View Cart</b>
          {count > 0 && (
            <small key={count} className="cart-count-badge">
              {count}
            </small>
          )}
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
