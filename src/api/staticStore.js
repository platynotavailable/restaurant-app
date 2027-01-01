import {
  DEFAULT_CATEGORIES,
  DEFAULT_MENU_ITEMS,
  DEFAULT_SUBCATEGORIES,
} from '../../server/data/defaultMenu.js'
import {
  calculateOrderPricing,
  computeEstimatedPrepMinutes,
  evaluatePartialOrFullCancellation,
  normalizeCustomerName,
  normalizePromoCode,
  resolveCartCustomization,
  validateOrderStatus,
  validateOrderType,
  validateQuantity,
} from '../../server/validation.js'

const STATIC_DB_KEY = 'forage_leaf_static_db_v1'

function createUuid() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0
    const v = c === 'x' ? r : (r & 0x3) | 0x8
    return v.toString(16)
  })
}

function loadDb() {
  try {
    const raw = localStorage.getItem(STATIC_DB_KEY)
    if (raw) {
      const parsed = JSON.parse(raw)
      if (parsed && typeof parsed === 'object') {
        return {
          sessions: parsed.sessions || {},
          carts: parsed.carts || {},
          orders: parsed.orders || {},
          nextOrderNumber: parsed.nextOrderNumber || 1001,
          nextCartItemId: parsed.nextCartItemId || 1,
        }
      }
    }
  } catch {
    // Reset corrupted local state gracefully
  }
  return {
    sessions: {},
    carts: {},
    orders: {},
    nextOrderNumber: 1001,
    nextCartItemId: 1,
  }
}

function saveDb(db) {
  localStorage.setItem(STATIC_DB_KEY, JSON.stringify(db))
}

function sumOptionsDelta(selectedOptions) {
  return Number(
    (selectedOptions || []).reduce((acc, opt) => acc + Number(opt.priceDelta || 0), 0).toFixed(2),
  )
}

function buildCartSummary(db, sessionId) {
  const rows = db.carts[sessionId] || []
  const items = []
  let itemCount = 0
  let subtotal = 0

  for (const row of rows) {
    const dish = DEFAULT_MENU_ITEMS.find((m) => m.id === row.menuItemId)
    if (!dish) continue
    const optionsPriceDelta = sumOptionsDelta(row.selectedOptions)
    const unitPrice = Number((dish.price + optionsPriceDelta).toFixed(2))
    const lineTotal = Number((unitPrice * row.quantity).toFixed(2))
    itemCount += row.quantity
    subtotal = Number((subtotal + lineTotal).toFixed(2))
    items.push({
      id: row.id,
      menuItemId: dish.id,
      configKey: row.configKey,
      name: dish.name,
      description: dish.description,
      basePrice: dish.price,
      optionsPriceDelta,
      unitPrice,
      quantity: row.quantity,
      lineTotal,
      imageKey: dish.imageKey,
      veg: dish.veg,
      available: dish.available,
      selectedOptions: row.selectedOptions || [],
      specialInstructions: row.specialInstructions || '',
    })
  }

  const session = db.sessions[sessionId]
  const pricing = calculateOrderPricing(subtotal, session?.promoCode || null)

  return {
    sessionId,
    items,
    itemCount,
    ...pricing,
  }
}

function createApiError(message, status, code) {
  const err = new Error(message)
  err.name = 'ApiError'
  err.status = status
  err.code = code
  return err
}

export async function staticFetchMenu() {
  const subcategoriesByCategory = {}
  for (const sub of DEFAULT_SUBCATEGORIES) {
    if (!subcategoriesByCategory[sub.categoryName]) {
      subcategoriesByCategory[sub.categoryName] = []
    }
    subcategoriesByCategory[sub.categoryName].push(sub)
  }
  return {
    categories: DEFAULT_CATEGORIES,
    subcategoriesByCategory,
    items: DEFAULT_MENU_ITEMS,
  }
}

export async function staticSaveSession({ sessionId, customerName, orderType }) {
  const db = loadDb()
  const now = new Date().toISOString()
  const cleanName = customerName !== undefined ? normalizeCustomerName(customerName) : undefined
  const cleanType = orderType !== undefined ? validateOrderType(orderType) : 'Dine-in'

  if (sessionId && db.sessions[sessionId]) {
    const existing = db.sessions[sessionId]
    const updated = {
      ...existing,
      customerName: cleanName !== undefined ? cleanName : existing.customerName,
      orderType: cleanType || existing.orderType,
      updatedAt: now,
      lastActiveAt: now,
    }
    db.sessions[sessionId] = updated
    saveDb(db)
    return updated
  }

  const id = createUuid()
  const created = {
    id,
    customerName: cleanName ?? null,
    orderType: cleanType,
    promoCode: null,
    createdAt: now,
    updatedAt: now,
    lastActiveAt: now,
  }
  db.sessions[id] = created
  db.carts[id] = []
  saveDb(db)
  return created
}

export async function staticFetchSession(sessionId) {
  const db = loadDb()
  const session = db.sessions[sessionId]
  if (!session) {
    throw createApiError('Customer session was not found.', 404, 'SESSION_NOT_FOUND')
  }
  return session
}

export async function staticFetchCart(sessionId) {
  const db = loadDb()
  if (!db.sessions[sessionId]) {
    throw createApiError('Customer session was not found.', 404, 'SESSION_NOT_FOUND')
  }
  return buildCartSummary(db, sessionId)
}

export async function staticApplyPromoCode(sessionId, rawPromoCode) {
  const db = loadDb()
  const session = db.sessions[sessionId]
  if (!session) {
    throw createApiError('Customer session was not found.', 404, 'SESSION_NOT_FOUND')
  }
  const promoCode = normalizePromoCode(rawPromoCode)
  db.sessions[sessionId] = {
    ...session,
    promoCode,
    updatedAt: new Date().toISOString(),
    lastActiveAt: new Date().toISOString(),
  }
  saveDb(db)
  return buildCartSummary(db, sessionId)
}

export async function staticRemovePromoCode(sessionId) {
  const db = loadDb()
  const session = db.sessions[sessionId]
  if (!session) {
    throw createApiError('Customer session was not found.', 404, 'SESSION_NOT_FOUND')
  }
  db.sessions[sessionId] = {
    ...session,
    promoCode: null,
    updatedAt: new Date().toISOString(),
    lastActiveAt: new Date().toISOString(),
  }
  saveDb(db)
  return buildCartSummary(db, sessionId)
}

export async function staticAddCartItem(
  sessionId,
  menuItemId,
  quantity = 1,
  { selectedOptions, specialInstructions } = {},
) {
  const db = loadDb()
  if (!db.sessions[sessionId]) {
    throw createApiError('Customer session was not found.', 404, 'SESSION_NOT_FOUND')
  }
  const dish = DEFAULT_MENU_ITEMS.find((m) => m.id === Number(menuItemId))
  if (!dish) {
    throw createApiError(`Menu item ${menuItemId} was not found.`, 404, 'MENU_ITEM_NOT_FOUND')
  }
  if (!dish.available) {
    throw createApiError(`${dish.name} is currently unavailable.`, 409, 'ITEM_UNAVAILABLE')
  }
  const qty = validateQuantity(quantity)
  const resolved = resolveCartCustomization(dish, selectedOptions, specialInstructions, {
    applyDefaultsForRequired: selectedOptions === undefined,
  })

  const rows = db.carts[sessionId] || []
  const existing = rows.find(
    (r) => r.menuItemId === dish.id && r.configKey === resolved.configKey,
  )
  const nextQty = (existing?.quantity || 0) + qty
  if (nextQty > 99) {
    throw createApiError('Maximum quantity per item is 99.', 400, 'INVALID_QUANTITY')
  }

  if (existing) {
    existing.quantity = nextQty
  } else {
    rows.push({
      id: db.nextCartItemId++,
      menuItemId: dish.id,
      configKey: resolved.configKey,
      selectedOptions: resolved.selectedOptions,
      specialInstructions: resolved.specialInstructions,
      quantity: nextQty,
    })
  }

  db.carts[sessionId] = rows
  saveDb(db)
  return buildCartSummary(db, sessionId)
}

export async function staticUpdateCartItemQuantity(
  sessionId,
  menuItemId,
  quantity,
  configKey = 'default',
) {
  const db = loadDb()
  if (!db.sessions[sessionId]) {
    throw createApiError('Customer session was not found.', 404, 'SESSION_NOT_FOUND')
  }
  const qty = validateQuantity(quantity, { allowZero: true })
  const rows = db.carts[sessionId] || []
  const idx = rows.findIndex((r) => r.menuItemId === Number(menuItemId) && r.configKey === configKey)

  if (qty === 0) {
    if (idx !== -1) rows.splice(idx, 1)
  } else {
    const dish = DEFAULT_MENU_ITEMS.find((m) => m.id === Number(menuItemId))
    if (!dish) {
      throw createApiError(`Menu item ${menuItemId} was not found.`, 404, 'MENU_ITEM_NOT_FOUND')
    }
    if (!dish.available) {
      throw createApiError(`${dish.name} is currently unavailable.`, 409, 'ITEM_UNAVAILABLE')
    }
    if (idx !== -1) {
      rows[idx].quantity = qty
    } else {
      const resolved = resolveCartCustomization(dish, undefined, '', {
        applyDefaultsForRequired: true,
      })
      rows.push({
        id: db.nextCartItemId++,
        menuItemId: dish.id,
        configKey: resolved.configKey,
        selectedOptions: resolved.selectedOptions,
        specialInstructions: resolved.specialInstructions,
        quantity: qty,
      })
    }
  }

  db.carts[sessionId] = rows
  saveDb(db)
  return buildCartSummary(db, sessionId)
}

export async function staticUpdateCartLineItemQuantity(sessionId, cartItemId, quantity) {
  const db = loadDb()
  if (!db.sessions[sessionId]) {
    throw createApiError('Customer session was not found.', 404, 'SESSION_NOT_FOUND')
  }
  const qty = validateQuantity(quantity, { allowZero: true })
  const rows = db.carts[sessionId] || []
  const idx = rows.findIndex((r) => r.id === Number(cartItemId))
  if (idx === -1) {
    throw createApiError(`Cart item ${cartItemId} was not found.`, 404, 'CART_ITEM_NOT_FOUND')
  }
  if (qty === 0) {
    rows.splice(idx, 1)
  } else {
    const dish = DEFAULT_MENU_ITEMS.find((m) => m.id === rows[idx].menuItemId)
    if (dish && !dish.available) {
      throw createApiError(`${dish.name} is currently unavailable.`, 409, 'ITEM_UNAVAILABLE')
    }
    rows[idx].quantity = qty
  }
  db.carts[sessionId] = rows
  saveDb(db)
  return buildCartSummary(db, sessionId)
}

export async function staticUpdateCartLineItem(
  sessionId,
  cartItemId,
  { quantity, selectedOptions, specialInstructions } = {},
) {
  const db = loadDb()
  if (!db.sessions[sessionId]) {
    throw createApiError('Customer session was not found.', 404, 'SESSION_NOT_FOUND')
  }
  const rows = db.carts[sessionId] || []
  const idx = rows.findIndex((r) => r.id === Number(cartItemId))
  if (idx === -1) {
    throw createApiError(`Cart item ${cartItemId} was not found.`, 404, 'CART_ITEM_NOT_FOUND')
  }

  const currentRow = rows[idx]
  if (quantity === 0) {
    rows.splice(idx, 1)
    db.carts[sessionId] = rows
    saveDb(db)
    return buildCartSummary(db, sessionId)
  }

  const dish = DEFAULT_MENU_ITEMS.find((m) => m.id === currentRow.menuItemId)
  if (!dish) {
    throw createApiError(
      `Menu item ${currentRow.menuItemId} was not found.`,
      404,
      'MENU_ITEM_NOT_FOUND',
    )
  }
  if (!dish.available) {
    throw createApiError(`${dish.name} is currently unavailable.`, 409, 'ITEM_UNAVAILABLE')
  }

  const resolved = resolveCartCustomization(
    dish,
    selectedOptions !== undefined ? selectedOptions : currentRow.selectedOptions,
    specialInstructions !== undefined ? specialInstructions : currentRow.specialInstructions,
    { applyDefaultsForRequired: false },
  )

  const nextQty = quantity !== undefined ? validateQuantity(quantity) : currentRow.quantity
  const conflictIdx = rows.findIndex(
    (r) =>
      r.id !== currentRow.id && r.menuItemId === dish.id && r.configKey === resolved.configKey,
  )

  if (conflictIdx !== -1) {
    const mergedQty = rows[conflictIdx].quantity + nextQty
    if (mergedQty > 99) {
      throw createApiError('Maximum quantity per item is 99.', 400, 'INVALID_QUANTITY')
    }
    rows[conflictIdx].quantity = mergedQty
    rows.splice(idx, 1)
  } else {
    rows[idx] = {
      ...currentRow,
      configKey: resolved.configKey,
      selectedOptions: resolved.selectedOptions,
      specialInstructions: resolved.specialInstructions,
      quantity: nextQty,
    }
  }

  db.carts[sessionId] = rows
  saveDb(db)
  return buildCartSummary(db, sessionId)
}

export async function staticPlaceOrder(sessionId, { customerName, orderType }) {
  const db = loadDb()
  const session = db.sessions[sessionId]
  if (!session) {
    throw createApiError('Customer session was not found.', 404, 'SESSION_NOT_FOUND')
  }
  const cartSummary = buildCartSummary(db, sessionId)
  if (cartSummary.items.length === 0) {
    throw createApiError('Cannot place an order with an empty cart.', 400, 'EMPTY_CART')
  }
  const unavailable = cartSummary.items.find((item) => !item.available)
  if (unavailable) {
    throw createApiError(`${unavailable.name} is currently unavailable.`, 409, 'ITEM_UNAVAILABLE')
  }

  const effectiveName =
    customerName !== undefined ? normalizeCustomerName(customerName) : session.customerName
  const effectiveType = orderType ? validateOrderType(orderType) : session.orderType
  const now = new Date().toISOString()

  db.sessions[sessionId] = {
    ...session,
    customerName: effectiveName,
    orderType: effectiveType,
    promoCode: null,
    updatedAt: now,
    lastActiveAt: now,
  }

  const itemsSnapshot = cartSummary.items.map((item, idx) => ({
    id: idx + 1,
    menuItemId: item.menuItemId,
    name: item.name,
    unitPrice: item.unitPrice,
    quantity: item.quantity,
    lineTotal: item.lineTotal,
    veg: item.veg,
    itemStatus: 'queued',
    selectedOptions: item.selectedOptions || [],
    specialInstructions: item.specialInstructions || '',
  }))

  const order = {
    id: createUuid(),
    orderNumber: `FL-${db.nextOrderNumber++}`,
    sessionId,
    customerName: effectiveName ?? null,
    orderType: effectiveType,
    status: 'received',
    itemCount: cartSummary.itemCount,
    subtotal: cartSummary.subtotal,
    promoCode: cartSummary.promoCode,
    promoLabel: cartSummary.promoLabel,
    discountRate: cartSummary.discountRate,
    discountAmount: cartSummary.discountAmount,
    taxableSubtotal: cartSummary.taxableSubtotal,
    taxRate: cartSummary.taxRate,
    taxAmount: cartSummary.taxAmount,
    totalAmount: cartSummary.totalAmount,
    tableNumber: effectiveType === 'Dine-in' ? 'Table 04' : 'Takeaway Counter',
    estimatedPrepMinutes: computeEstimatedPrepMinutes(itemsSnapshot, false),
    kitchenDelay: false,
    serverNotified: false,
    cancellationOutcome: null,
    refundAmount: 0,
    receivedAt: now,
    preparingAt: null,
    readyAt: null,
    cancelledAt: null,
    createdAt: now,
    updatedAt: now,
    items: itemsSnapshot,
  }

  db.orders[order.id] = order
  db.carts[sessionId] = []
  saveDb(db)
  return order
}

export async function staticFetchOrdersBySession(sessionId) {
  const db = loadDb()
  if (!db.sessions[sessionId]) {
    throw createApiError('Customer session was not found.', 404, 'SESSION_NOT_FOUND')
  }
  return Object.values(db.orders)
    .filter((o) => o.sessionId === sessionId)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
}

export async function staticFetchOrderById(sessionId, orderId) {
  const db = loadDb()
  const order = db.orders[orderId]
  if (!order) {
    throw createApiError('Order was not found.', 404, 'ORDER_NOT_FOUND')
  }
  if (sessionId && order.sessionId !== sessionId) {
    throw createApiError('Order does not belong to this customer session.', 403, 'FORBIDDEN')
  }
  return order
}

export async function staticUpdateOrderStatus(orderId, rawStatus) {
  const db = loadDb()
  const order = db.orders[orderId]
  if (!order) {
    throw createApiError('Order was not found.', 404, 'ORDER_NOT_FOUND')
  }
  const status = validateOrderStatus(rawStatus)
  const now = new Date().toISOString()
  order.status = status
  order.updatedAt = now
  if (status === 'preparing') {
    if (!order.preparingAt) order.preparingAt = now
    for (const item of order.items) {
      if (item.itemStatus === 'queued') item.itemStatus = 'preparing'
    }
  } else if (status === 'ready') {
    if (!order.preparingAt) order.preparingAt = now
    if (!order.readyAt) order.readyAt = now
    order.kitchenDelay = false
    for (const item of order.items) {
      if (item.itemStatus !== 'cancelled') item.itemStatus = 'ready'
    }
  } else if (status === 'cancelled') {
    order.cancelledAt = now
    for (const item of order.items) {
      item.itemStatus = 'cancelled'
    }
  }
  db.orders[orderId] = order
  saveDb(db)
  return order
}

export async function staticUpdateOrderKitchen(orderId, { action, itemId } = {}) {
  const db = loadDb()
  const order = db.orders[orderId]
  if (!order) {
    throw createApiError('Order was not found.', 404, 'ORDER_NOT_FOUND')
  }
  const now = new Date().toISOString()
  if (action === 'notify_server') {
    order.serverNotified = true
    order.updatedAt = now
    saveDb(db)
    return order
  }
  if (order.status === 'cancelled' || order.status === 'completed') {
    throw createApiError(`Cannot modify closed order (${order.status}).`, 409, 'ORDER_CLOSED')
  }
  if (action === 'start_item') {
    const target =
      itemId !== undefined
        ? order.items.find((i) => i.id === Number(itemId) && i.itemStatus !== 'cancelled')
        : order.items.find((i) => i.itemStatus === 'queued')
    if (target) target.itemStatus = 'preparing'
    if (order.items.some((i) => i.itemStatus === 'preparing')) {
      order.status = 'preparing'
      if (!order.preparingAt) order.preparingAt = now
    }
  } else if (action === 'start_all') {
    return staticUpdateOrderStatus(orderId, 'preparing')
  } else if (action === 'toggle_delay') {
    order.kitchenDelay = !order.kitchenDelay
    order.estimatedPrepMinutes = computeEstimatedPrepMinutes(order.items, order.kitchenDelay)
  } else if (action === 'mark_ready') {
    return staticUpdateOrderStatus(orderId, 'ready')
  } else {
    throw createApiError('Unsupported kitchen action.', 400, 'INVALID_KITCHEN_ACTION')
  }
  order.updatedAt = now
  db.orders[orderId] = order
  saveDb(db)
  return order
}

export async function staticCancelOrder(sessionId, orderId) {
  const db = loadDb()
  const order = db.orders[orderId]
  if (!order) {
    throw createApiError('Order was not found.', 404, 'ORDER_NOT_FOUND')
  }
  if (sessionId && order.sessionId !== sessionId) {
    throw createApiError('Order does not belong to this customer session.', 403, 'FORBIDDEN')
  }
  if (order.status === 'ready' || order.status === 'completed') {
    throw createApiError(
      'Order has already been prepared and cannot be cancelled.',
      409,
      'CANCELLATION_UNAVAILABLE',
    )
  }

  const now = new Date().toISOString()
  const evaluation = evaluatePartialOrFullCancellation(order, now)
  if (!evaluation) {
    return {
      outcome: 'unavailable',
      reason: 'already_preparing',
      message: 'This order is already being prepared and cannot be cancelled.',
      order,
      cancelledItems: [],
      keptItems: order.items.filter((i) => i.itemStatus !== 'cancelled'),
      refundCalculation: null,
    }
  }

  const cancelledIdSet = new Set(evaluation.cancelledItemIds)
  for (const item of order.items) {
    if (cancelledIdSet.has(item.id)) {
      item.itemStatus = 'cancelled'
    }
  }
  Object.assign(order, evaluation.orderPatch)
  db.orders[orderId] = order
  saveDb(db)

  return {
    outcome: evaluation.outcome,
    order,
    cancelledItems: order.items.filter((i) => cancelledIdSet.has(i.id)),
    keptItems: order.items.filter((i) => i.itemStatus !== 'cancelled'),
    refundCalculation: evaluation.refundCalculation,
  }
}
