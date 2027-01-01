import { randomUUID } from 'node:crypto'
import {
  DEFAULT_CATEGORIES,
  DEFAULT_MENU_ITEMS,
  DEFAULT_SUBCATEGORIES,
} from '../data/defaultMenu.js'
import {
  HttpError,
  calculateOrderPricing,
  computeEstimatedPrepMinutes,
  evaluatePartialOrFullCancellation,
  matchesMenuSearch,
  normalizePromoCode,
  resolveCartCustomization,
} from '../validation.js'

function sumOptionsDelta(selectedOptions) {
  return Number(
    (selectedOptions || []).reduce((acc, opt) => acc + Number(opt.priceDelta || 0), 0).toFixed(2),
  )
}

/**
 * Local in-memory store used only when Supabase credentials are not yet configured.
 * Mirrors the relational schema and constraints of supabase/schema.sql.
 */
export class MemoryStore {
  constructor() {
    this.categories = DEFAULT_CATEGORIES.map((c) => ({ ...c }))
    this.subcategories = DEFAULT_SUBCATEGORIES.map((s) => ({ ...s }))
    this.menuItems = DEFAULT_MENU_ITEMS.map((m) => structuredClone(m))
    this.sessions = new Map()
    this.carts = new Map()
    this.orders = new Map()
    this.nextOrderNumber = 1001
    this.nextCartItemId = 1
  }

  async getMenu({ category, subcategory, search } = {}) {
    let items = this.menuItems
      .slice()
      .sort((a, b) => a.displayOrder - b.displayOrder || a.id - b.id)

    if (category && category !== 'All') {
      items = items.filter((item) => item.category.toLowerCase() === category.toLowerCase())
    }
    if (subcategory && !subcategory.startsWith('All ')) {
      items = items.filter((item) => item.subcategory.toLowerCase() === subcategory.toLowerCase())
    }
    if (search && search.trim()) {
      items = items.filter((item) => matchesMenuSearch(item, search))
    }

    const activeCategories = this.categories
      .filter((c) => c.isActive)
      .slice()
      .sort((a, b) => a.displayOrder - b.displayOrder)

    const subcategoriesByCategory = {}
    for (const sub of this.subcategories
      .filter((s) => s.isActive)
      .slice()
      .sort((a, b) => a.displayOrder - b.displayOrder)) {
      if (!subcategoriesByCategory[sub.categoryName]) {
        subcategoriesByCategory[sub.categoryName] = []
      }
      subcategoriesByCategory[sub.categoryName].push(sub)
    }

    return {
      categories: activeCategories,
      subcategoriesByCategory,
      items: items.map((item) => structuredClone(item)),
    }
  }

  async getMenuItemById(menuItemId) {
    const item = this.menuItems.find((entry) => entry.id === menuItemId)
    if (!item) {
      throw new HttpError(404, 'MENU_ITEM_NOT_FOUND', `Menu item ${menuItemId} was not found.`)
    }
    return structuredClone(item)
  }

  async createOrUpdateSession({ sessionId, customerName, orderType }) {
    const now = new Date().toISOString()
    if (sessionId && this.sessions.has(sessionId)) {
      const existing = this.sessions.get(sessionId)
      const updated = {
        ...existing,
        customerName: customerName !== undefined ? customerName : existing.customerName,
        orderType: orderType || existing.orderType,
        updatedAt: now,
        lastActiveAt: now,
      }
      this.sessions.set(sessionId, updated)
      return { ...updated }
    }

    const id = randomUUID()
    const created = {
      id,
      customerName: customerName ?? null,
      orderType: orderType || 'Dine-in',
      promoCode: null,
      createdAt: now,
      updatedAt: now,
      lastActiveAt: now,
    }
    this.sessions.set(id, created)
    this.carts.set(id, [])
    return { ...created }
  }

  async getSession(sessionId) {
    const session = this.sessions.get(sessionId)
    if (!session) {
      throw new HttpError(404, 'SESSION_NOT_FOUND', 'Customer session was not found.')
    }
    return { ...session }
  }

  async updateSession(sessionId, { customerName, orderType }) {
    const existing = await this.getSession(sessionId)
    const now = new Date().toISOString()
    const updated = {
      ...existing,
      customerName: customerName !== undefined ? customerName : existing.customerName,
      orderType: orderType !== undefined ? orderType : existing.orderType,
      updatedAt: now,
      lastActiveAt: now,
    }
    this.sessions.set(sessionId, updated)
    return { ...updated }
  }

  _buildCartSummary(sessionId) {
    const sessionRows = this.carts.get(sessionId) || []
    const items = []
    let itemCount = 0
    let subtotal = 0

    for (const row of sessionRows) {
      const dish = this.menuItems.find((m) => m.id === row.menuItemId)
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
        selectedOptions: structuredClone(row.selectedOptions || []),
        specialInstructions: row.specialInstructions || '',
      })
    }

    const session = this.sessions.get(sessionId)
    const pricing = calculateOrderPricing(subtotal, session?.promoCode || null)

    return {
      sessionId,
      items,
      itemCount,
      ...pricing,
    }
  }

  async getCart(sessionId) {
    await this.getSession(sessionId)
    return this._buildCartSummary(sessionId)
  }

  async setCartPromo(sessionId, rawPromoCode) {
    const session = await this.getSession(sessionId)
    const promoCode = normalizePromoCode(rawPromoCode)
    const updated = {
      ...session,
      promoCode,
      updatedAt: new Date().toISOString(),
      lastActiveAt: new Date().toISOString(),
    }
    this.sessions.set(sessionId, updated)
    return this._buildCartSummary(sessionId)
  }

  async clearCartPromo(sessionId) {
    const session = await this.getSession(sessionId)
    this.sessions.set(sessionId, {
      ...session,
      promoCode: null,
      updatedAt: new Date().toISOString(),
      lastActiveAt: new Date().toISOString(),
    })
    return this._buildCartSummary(sessionId)
  }

  async addCartItem(sessionId, menuItemId, quantityDelta = 1, customization = {}) {
    await this.getSession(sessionId)
    const dish = await this.getMenuItemById(menuItemId)
    if (!dish.available) {
      throw new HttpError(409, 'ITEM_UNAVAILABLE', `${dish.name} is currently unavailable.`)
    }

    const hasExplicitOptions = customization.selectedOptions !== undefined
    const resolved = resolveCartCustomization(
      dish,
      customization.selectedOptions,
      customization.specialInstructions,
      { applyDefaultsForRequired: !hasExplicitOptions },
    )

    const sessionRows = this.carts.get(sessionId) || []
    const existing = sessionRows.find(
      (row) => row.menuItemId === menuItemId && row.configKey === resolved.configKey,
    )

    const nextQty = (existing?.quantity || 0) + quantityDelta
    if (nextQty > 99) {
      throw new HttpError(400, 'INVALID_QUANTITY', 'Maximum quantity per item is 99.')
    }

    if (existing) {
      existing.quantity = nextQty
    } else {
      sessionRows.push({
        id: this.nextCartItemId++,
        menuItemId,
        configKey: resolved.configKey,
        selectedOptions: resolved.selectedOptions,
        specialInstructions: resolved.specialInstructions,
        quantity: nextQty,
      })
    }

    this.carts.set(sessionId, sessionRows)
    return this._buildCartSummary(sessionId)
  }

  async setCartItemQuantity(sessionId, menuItemId, quantity, configKey = 'default') {
    await this.getSession(sessionId)
    const sessionRows = this.carts.get(sessionId) || []
    const idx = sessionRows.findIndex(
      (row) => row.menuItemId === menuItemId && row.configKey === configKey,
    )

    if (quantity === 0) {
      if (idx !== -1) sessionRows.splice(idx, 1)
      this.carts.set(sessionId, sessionRows)
      return this._buildCartSummary(sessionId)
    }

    const dish = await this.getMenuItemById(menuItemId)
    if (!dish.available) {
      throw new HttpError(409, 'ITEM_UNAVAILABLE', `${dish.name} is currently unavailable.`)
    }

    if (idx !== -1) {
      sessionRows[idx].quantity = quantity
    } else {
      const resolved = resolveCartCustomization(dish, undefined, '', {
        applyDefaultsForRequired: true,
      })
      sessionRows.push({
        id: this.nextCartItemId++,
        menuItemId,
        configKey: resolved.configKey,
        selectedOptions: resolved.selectedOptions,
        specialInstructions: resolved.specialInstructions,
        quantity,
      })
    }

    this.carts.set(sessionId, sessionRows)
    return this._buildCartSummary(sessionId)
  }

  async setCartLineItemQuantity(sessionId, cartItemId, quantity) {
    await this.getSession(sessionId)
    const sessionRows = this.carts.get(sessionId) || []
    const idx = sessionRows.findIndex((row) => row.id === cartItemId)
    if (idx === -1) {
      throw new HttpError(404, 'CART_ITEM_NOT_FOUND', `Cart item ${cartItemId} was not found.`)
    }

    if (quantity === 0) {
      sessionRows.splice(idx, 1)
      this.carts.set(sessionId, sessionRows)
      return this._buildCartSummary(sessionId)
    }

    const dish = await this.getMenuItemById(sessionRows[idx].menuItemId)
    if (!dish.available) {
      throw new HttpError(409, 'ITEM_UNAVAILABLE', `${dish.name} is currently unavailable.`)
    }

    sessionRows[idx].quantity = quantity
    this.carts.set(sessionId, sessionRows)
    return this._buildCartSummary(sessionId)
  }

  async updateCartLineItem(sessionId, cartItemId, { quantity, selectedOptions, specialInstructions } = {}) {
    await this.getSession(sessionId)
    const sessionRows = this.carts.get(sessionId) || []
    const idx = sessionRows.findIndex((row) => row.id === cartItemId)
    if (idx === -1) {
      throw new HttpError(404, 'CART_ITEM_NOT_FOUND', `Cart item ${cartItemId} was not found.`)
    }

    const currentRow = sessionRows[idx]
    if (quantity === 0) {
      sessionRows.splice(idx, 1)
      this.carts.set(sessionId, sessionRows)
      return this._buildCartSummary(sessionId)
    }

    const dish = await this.getMenuItemById(currentRow.menuItemId)
    if (!dish.available) {
      throw new HttpError(409, 'ITEM_UNAVAILABLE', `${dish.name} is currently unavailable.`)
    }

    const resolved = resolveCartCustomization(
      dish,
      selectedOptions !== undefined ? selectedOptions : currentRow.selectedOptions,
      specialInstructions !== undefined ? specialInstructions : currentRow.specialInstructions,
      { applyDefaultsForRequired: false },
    )

    const nextQty = quantity !== undefined ? quantity : currentRow.quantity
    const conflictIdx = sessionRows.findIndex(
      (row) =>
        row.id !== cartItemId &&
        row.menuItemId === dish.id &&
        row.configKey === resolved.configKey,
    )

    if (conflictIdx !== -1) {
      const mergedQty = sessionRows[conflictIdx].quantity + nextQty
      if (mergedQty > 99) {
        throw new HttpError(400, 'INVALID_QUANTITY', 'Maximum quantity per item is 99.')
      }
      sessionRows[conflictIdx].quantity = mergedQty
      sessionRows.splice(idx, 1)
    } else {
      sessionRows[idx] = {
        ...currentRow,
        configKey: resolved.configKey,
        selectedOptions: resolved.selectedOptions,
        specialInstructions: resolved.specialInstructions,
        quantity: nextQty,
      }
    }

    this.carts.set(sessionId, sessionRows)
    return this._buildCartSummary(sessionId)
  }

  async removeCartItem(sessionId, menuItemId, configKey = 'default') {
    await this.getSession(sessionId)
    const sessionRows = this.carts.get(sessionId) || []
    const nextRows = sessionRows.filter(
      (row) => !(row.menuItemId === menuItemId && row.configKey === configKey),
    )
    this.carts.set(sessionId, nextRows)
    return this._buildCartSummary(sessionId)
  }

  async removeCartLineItem(sessionId, cartItemId) {
    await this.getSession(sessionId)
    const sessionRows = this.carts.get(sessionId) || []
    const nextRows = sessionRows.filter((row) => row.id !== cartItemId)
    if (nextRows.length === sessionRows.length) {
      throw new HttpError(404, 'CART_ITEM_NOT_FOUND', `Cart item ${cartItemId} was not found.`)
    }
    this.carts.set(sessionId, nextRows)
    return this._buildCartSummary(sessionId)
  }

  async clearCart(sessionId) {
    await this.getSession(sessionId)
    this.carts.set(sessionId, [])
    return this._buildCartSummary(sessionId)
  }

  async placeOrder({ sessionId, customerName, orderType }) {
    const session = await this.getSession(sessionId)
    const cartSummary = this._buildCartSummary(sessionId)

    if (cartSummary.items.length === 0) {
      throw new HttpError(400, 'EMPTY_CART', 'Cannot place an order with an empty cart.')
    }

    const unavailable = cartSummary.items.find((item) => !item.available)
    if (unavailable) {
      throw new HttpError(409, 'ITEM_UNAVAILABLE', `${unavailable.name} is currently unavailable.`)
    }

    const effectiveName = customerName !== undefined ? customerName : session.customerName
    const effectiveType = orderType || session.orderType
    await this.updateSession(sessionId, {
      customerName: effectiveName,
      orderType: effectiveType,
    })

    const now = new Date().toISOString()
    const itemsSnapshot = cartSummary.items.map((item, idx) => ({
      id: idx + 1,
      menuItemId: item.menuItemId,
      name: item.name,
      unitPrice: item.unitPrice,
      quantity: item.quantity,
      lineTotal: item.lineTotal,
      veg: item.veg,
      itemStatus: 'queued',
      selectedOptions: structuredClone(item.selectedOptions || []),
      specialInstructions: item.specialInstructions || '',
    }))
    const order = {
      id: randomUUID(),
      orderNumber: `FL-${this.nextOrderNumber++}`,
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

    this.orders.set(order.id, order)
    this.carts.set(sessionId, [])
    const updatedSession = this.sessions.get(sessionId)
    if (updatedSession) {
      updatedSession.promoCode = null
    }
    return structuredClone(order)
  }

  async getOrderById(orderId) {
    const order = this.orders.get(orderId)
    if (!order) {
      throw new HttpError(404, 'ORDER_NOT_FOUND', 'Order was not found.')
    }
    return structuredClone(order)
  }

  async getOrdersBySession(sessionId) {
    await this.getSession(sessionId)
    return Array.from(this.orders.values())
      .filter((order) => order.sessionId === sessionId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map((order) => structuredClone(order))
  }

  async updateOrderStatus(orderId, status) {
    const order = this.orders.get(orderId)
    if (!order) {
      throw new HttpError(404, 'ORDER_NOT_FOUND', 'Order was not found.')
    }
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
    return structuredClone(order)
  }

  async updateOrderKitchen(orderId, { action, itemId } = {}) {
    const order = this.orders.get(orderId)
    if (!order) {
      throw new HttpError(404, 'ORDER_NOT_FOUND', 'Order was not found.')
    }
    const now = new Date().toISOString()

    if (action === 'notify_server') {
      order.serverNotified = true
      order.updatedAt = now
      return structuredClone(order)
    }

    if (order.status === 'cancelled' || order.status === 'completed') {
      throw new HttpError(409, 'ORDER_CLOSED', `Cannot modify closed order (${order.status}).`)
    }

    if (action === 'start_item') {
      const target =
        itemId !== undefined
          ? order.items.find((i) => i.id === Number(itemId) && i.itemStatus !== 'cancelled')
          : order.items.find((i) => i.itemStatus === 'queued')
      if (target) {
        target.itemStatus = 'preparing'
      }
      if (order.items.some((i) => i.itemStatus === 'preparing')) {
        order.status = 'preparing'
        if (!order.preparingAt) order.preparingAt = now
      }
    } else if (action === 'start_all') {
      return this.updateOrderStatus(orderId, 'preparing')
    } else if (action === 'toggle_delay') {
      order.kitchenDelay = !order.kitchenDelay
      order.estimatedPrepMinutes = computeEstimatedPrepMinutes(order.items, order.kitchenDelay)
    } else if (action === 'mark_ready') {
      return this.updateOrderStatus(orderId, 'ready')
    } else {
      throw new HttpError(400, 'INVALID_KITCHEN_ACTION', 'Unsupported kitchen action.')
    }

    order.updatedAt = now
    return structuredClone(order)
  }

  async cancelOrder(orderId) {
    const order = this.orders.get(orderId)
    if (!order) {
      throw new HttpError(404, 'ORDER_NOT_FOUND', 'Order was not found.')
    }
    if (order.status === 'ready' || order.status === 'completed') {
      throw new HttpError(
        409,
        'CANCELLATION_UNAVAILABLE',
        'Order has already been prepared and cannot be cancelled.',
      )
    }

    const now = new Date().toISOString()
    const evaluation = evaluatePartialOrFullCancellation(order, now)
    if (!evaluation) {
      const keptItems = order.items
        .filter((i) => i.itemStatus !== 'cancelled')
        .map((i) => structuredClone(i))
      return {
        outcome: 'unavailable',
        reason: 'already_preparing',
        message: 'This order is already being prepared and cannot be cancelled.',
        order: structuredClone(order),
        cancelledItems: [],
        keptItems,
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

    const cancelledItems = order.items
      .filter((i) => cancelledIdSet.has(i.id))
      .map((i) => structuredClone(i))
    const keptItems = order.items
      .filter((i) => i.itemStatus !== 'cancelled')
      .map((i) => structuredClone(i))

    return {
      outcome: evaluation.outcome,
      order: structuredClone(order),
      cancelledItems,
      keptItems,
      refundCalculation: evaluation.refundCalculation,
    }
  }
}
