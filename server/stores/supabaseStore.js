import { createClient } from '@supabase/supabase-js'
import {
  HttpError,
  PROMO_CODES,
  calculateOrderPricing,
  computeEstimatedPrepMinutes,
  evaluatePartialOrFullCancellation,
  matchesMenuSearch,
  normalizePromoCode,
  resolveCartCustomization,
} from '../validation.js'

const MENU_ITEM_SELECT =
  'id, category_id, subcategory_id, name, description, detailed_description, serving_info, price, image_key, is_vegetarian, is_available, display_order, dietary_tags, allergens, spice_level, prep_time, calories, menu_badges, chef_note, featured_ingredients, customization_groups, menu_categories(name), menu_subcategories(name)'

function mapCategory(row) {
  return {
    id: row.id,
    name: row.name,
    slug: row.slug,
    displayOrder: row.display_order,
    isActive: row.is_active,
  }
}

function mapSubcategory(row, categoryName) {
  return {
    id: row.id,
    categoryId: row.category_id,
    categoryName,
    name: row.name,
    slug: row.slug,
    displayOrder: row.display_order,
    isActive: row.is_active,
  }
}

function mapMenuItem(row) {
  return {
    id: row.id,
    categoryId: row.category_id,
    category: row.menu_categories?.name || '',
    subcategoryId: row.subcategory_id,
    subcategory: row.menu_subcategories?.name || '',
    name: row.name,
    description: row.description,
    detailedDescription: row.detailed_description || row.description,
    servingInfo: row.serving_info || 'Serves 1',
    price: Number(row.price),
    imageKey: row.image_key,
    veg: Boolean(row.is_vegetarian),
    available: Boolean(row.is_available),
    displayOrder: row.display_order,
    dietaryTags: Array.isArray(row.dietary_tags) ? row.dietary_tags : [],
    allergens: Array.isArray(row.allergens) ? row.allergens : [],
    spiceLevel: row.spice_level || null,
    prepTime: row.prep_time || null,
    calories: row.calories || null,
    menuBadges: Array.isArray(row.menu_badges) ? row.menu_badges : [],
    chefNote: row.chef_note || '',
    featuredIngredients: Array.isArray(row.featured_ingredients) ? row.featured_ingredients : [],
    customizationGroups: Array.isArray(row.customization_groups) ? row.customization_groups : [],
  }
}

function mapSession(row) {
  return {
    id: row.id,
    customerName: row.customer_name,
    orderType: row.order_type,
    promoCode: row.promo_code || null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    lastActiveAt: row.last_active_at,
  }
}

function mapOrder(row) {
  const subtotal = Number(row.subtotal)
  const promoCode = row.promo_code || null
  const promo = promoCode && PROMO_CODES[promoCode] ? PROMO_CODES[promoCode] : null
  const discountAmount = Number(row.discount_amount || 0)
  const taxRate = row.tax_rate !== undefined && row.tax_rate !== null ? Number(row.tax_rate) : 0.05
  const taxAmount = Number(row.tax_amount || 0)

  return {
    id: row.id,
    orderNumber: row.order_number,
    sessionId: row.session_id,
    customerName: row.customer_name,
    orderType: row.order_type,
    status: row.status,
    itemCount: row.item_count,
    subtotal,
    promoCode,
    promoLabel: promo?.label || null,
    discountRate: promo?.discountRate || 0,
    discountAmount,
    taxableSubtotal: Number(Math.max(0, subtotal - discountAmount).toFixed(2)),
    taxRate,
    taxAmount,
    totalAmount: Number(row.total_amount),
    tableNumber: row.table_number || (row.order_type === 'Dine-in' ? 'Table 04' : 'Takeaway Counter'),
    estimatedPrepMinutes: row.estimated_prep_minutes || 15,
    kitchenDelay: Boolean(row.kitchen_delay),
    serverNotified: Boolean(row.server_notified),
    cancellationOutcome: row.cancellation_outcome || null,
    refundAmount: Number(row.refund_amount || 0),
    receivedAt: row.received_at || row.created_at,
    preparingAt: row.preparing_at || null,
    readyAt: row.ready_at || null,
    cancelledAt: row.cancelled_at || null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    items: (row.order_items || [])
      .slice()
      .sort((a, b) => a.id - b.id)
      .map((oi) => ({
        id: oi.id,
        menuItemId: oi.menu_item_id,
        name: oi.item_name,
        unitPrice: Number(oi.unit_price),
        quantity: oi.quantity,
        lineTotal: Number(oi.line_total),
        veg: Boolean(oi.is_vegetarian),
        itemStatus: oi.item_status || 'queued',
        selectedOptions: Array.isArray(oi.selected_options) ? oi.selected_options : [],
        specialInstructions: oi.special_instructions || '',
      })),
  }
}

function sumOptionsDelta(selectedOptions) {
  return Number(
    (selectedOptions || []).reduce((acc, opt) => acc + Number(opt.priceDelta || 0), 0).toFixed(2),
  )
}

/**
 * Supabase (PostgreSQL) repository using the server-only service-role key.
 */
export class SupabaseStore {
  constructor(supabaseUrl, serviceRoleKey) {
    this.client = createClient(supabaseUrl, serviceRoleKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
      },
    })
  }

  _throwDbError(error, fallbackMessage) {
    if (error?.code === 'PGRST116') {
      throw new HttpError(404, 'NOT_FOUND', fallbackMessage)
    }
    throw new HttpError(500, 'DATABASE_ERROR', error?.message || fallbackMessage)
  }

  async getMenu({ category, subcategory, search } = {}) {
    const [{ data: catRows, error: catErr }, { data: subRows, error: subErr }, { data: itemRows, error: itemErr }] =
      await Promise.all([
        this.client
          .from('menu_categories')
          .select('id, name, slug, display_order, is_active')
          .eq('is_active', true)
          .order('display_order', { ascending: true }),
        this.client
          .from('menu_subcategories')
          .select('id, category_id, name, slug, display_order, is_active')
          .eq('is_active', true)
          .order('display_order', { ascending: true }),
        this.client
          .from('menu_items')
          .select(MENU_ITEM_SELECT)
          .order('display_order', { ascending: true })
          .order('id', { ascending: true }),
      ])

    if (catErr) this._throwDbError(catErr, 'Failed to load menu categories.')
    if (subErr) this._throwDbError(subErr, 'Failed to load menu subcategories.')
    if (itemErr) this._throwDbError(itemErr, 'Failed to load menu items.')

    const categories = (catRows || []).map(mapCategory)
    const categoryNameById = new Map(categories.map((c) => [c.id, c.name]))

    const subcategoriesByCategory = {}
    for (const row of subRows || []) {
      const catName = categoryNameById.get(row.category_id)
      if (!catName) continue
      if (!subcategoriesByCategory[catName]) subcategoriesByCategory[catName] = []
      subcategoriesByCategory[catName].push(mapSubcategory(row, catName))
    }

    let items = (itemRows || []).map(mapMenuItem)

    if (category && category !== 'All') {
      items = items.filter((item) => item.category.toLowerCase() === category.toLowerCase())
    }
    if (subcategory && !subcategory.startsWith('All ')) {
      items = items.filter((item) => item.subcategory.toLowerCase() === subcategory.toLowerCase())
    }
    if (search && search.trim()) {
      items = items.filter((item) => matchesMenuSearch(item, search))
    }

    return { categories, subcategoriesByCategory, items }
  }

  async getMenuItemById(menuItemId) {
    const { data, error } = await this.client
      .from('menu_items')
      .select(MENU_ITEM_SELECT)
      .eq('id', menuItemId)
      .single()

    if (error) {
      if (error.code === 'PGRST116') {
        throw new HttpError(404, 'MENU_ITEM_NOT_FOUND', `Menu item ${menuItemId} was not found.`)
      }
      this._throwDbError(error, 'Failed to fetch menu item.')
    }

    return mapMenuItem(data)
  }

  async createOrUpdateSession({ sessionId, customerName, orderType }) {
    if (sessionId) {
      const { data: existing } = await this.client
        .from('customer_sessions')
        .select('*')
        .eq('id', sessionId)
        .maybeSingle()

      if (existing) {
        return this.updateSession(sessionId, { customerName, orderType })
      }
    }

    const { data, error } = await this.client
      .from('customer_sessions')
      .insert({
        customer_name: customerName ?? null,
        order_type: orderType || 'Dine-in',
        last_active_at: new Date().toISOString(),
      })
      .select('*')
      .single()

    if (error) this._throwDbError(error, 'Failed to create customer session.')
    return mapSession(data)
  }

  async getSession(sessionId) {
    const { data, error } = await this.client
      .from('customer_sessions')
      .select('*')
      .eq('id', sessionId)
      .single()

    if (error) {
      if (error.code === 'PGRST116') {
        throw new HttpError(404, 'SESSION_NOT_FOUND', 'Customer session was not found.')
      }
      this._throwDbError(error, 'Failed to fetch customer session.')
    }

    return mapSession(data)
  }

  async updateSession(sessionId, { customerName, orderType }) {
    await this.getSession(sessionId)
    const patch = { last_active_at: new Date().toISOString() }
    if (customerName !== undefined) patch.customer_name = customerName
    if (orderType !== undefined) patch.order_type = orderType

    const { data, error } = await this.client
      .from('customer_sessions')
      .update(patch)
      .eq('id', sessionId)
      .select('*')
      .single()

    if (error) this._throwDbError(error, 'Failed to update customer session.')
    return mapSession(data)
  }

  async _buildCartSummary(sessionId, sessionPromoCode = undefined) {
    const [{ data, error }, promoCode] = await Promise.all([
      this.client
        .from('cart_items')
        .select(
          'id, menu_item_id, config_key, selected_options, special_instructions, quantity, menu_items(id, name, description, price, image_key, is_vegetarian, is_available)',
        )
        .eq('session_id', sessionId)
        .order('id', { ascending: true }),
      sessionPromoCode !== undefined
        ? Promise.resolve(sessionPromoCode)
        : this.getSession(sessionId).then((s) => s.promoCode || null),
    ])

    if (error) this._throwDbError(error, 'Failed to load cart.')

    const items = []
    let itemCount = 0
    let subtotal = 0

    for (const row of data || []) {
      const dish = row.menu_items
      if (!dish) continue
      const selectedOptions = Array.isArray(row.selected_options) ? row.selected_options : []
      const basePrice = Number(dish.price)
      const optionsPriceDelta = sumOptionsDelta(selectedOptions)
      const unitPrice = Number((basePrice + optionsPriceDelta).toFixed(2))
      const lineTotal = Number((unitPrice * row.quantity).toFixed(2))
      itemCount += row.quantity
      subtotal = Number((subtotal + lineTotal).toFixed(2))
      items.push({
        id: row.id,
        menuItemId: dish.id,
        configKey: row.config_key || 'default',
        name: dish.name,
        description: dish.description,
        basePrice,
        optionsPriceDelta,
        unitPrice,
        quantity: row.quantity,
        lineTotal,
        imageKey: dish.image_key,
        veg: Boolean(dish.is_vegetarian),
        available: Boolean(dish.is_available),
        selectedOptions,
        specialInstructions: row.special_instructions || '',
      })
    }

    const pricing = calculateOrderPricing(subtotal, promoCode)
    return {
      sessionId,
      items,
      itemCount,
      ...pricing,
    }
  }

  async getCart(sessionId) {
    const session = await this.getSession(sessionId)
    return this._buildCartSummary(sessionId, session.promoCode || null)
  }

  async setCartPromo(sessionId, rawPromoCode) {
    await this.getSession(sessionId)
    const promoCode = normalizePromoCode(rawPromoCode)
    const { error } = await this.client
      .from('customer_sessions')
      .update({ promo_code: promoCode, last_active_at: new Date().toISOString() })
      .eq('id', sessionId)
    if (error) this._throwDbError(error, 'Failed to apply promo code.')
    return this._buildCartSummary(sessionId, promoCode)
  }

  async clearCartPromo(sessionId) {
    await this.getSession(sessionId)
    const { error } = await this.client
      .from('customer_sessions')
      .update({ promo_code: null, last_active_at: new Date().toISOString() })
      .eq('id', sessionId)
    if (error) this._throwDbError(error, 'Failed to remove promo code.')
    return this._buildCartSummary(sessionId, null)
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

    const { data: existing, error: fetchErr } = await this.client
      .from('cart_items')
      .select('id, quantity')
      .eq('session_id', sessionId)
      .eq('menu_item_id', menuItemId)
      .eq('config_key', resolved.configKey)
      .maybeSingle()

    if (fetchErr) this._throwDbError(fetchErr, 'Failed to inspect cart item.')

    const nextQty = (existing?.quantity || 0) + quantityDelta
    if (nextQty > 99) {
      throw new HttpError(400, 'INVALID_QUANTITY', 'Maximum quantity per item is 99.')
    }

    const { error: upsertErr } = await this.client.from('cart_items').upsert(
      {
        session_id: sessionId,
        menu_item_id: menuItemId,
        config_key: resolved.configKey,
        selected_options: resolved.selectedOptions,
        special_instructions: resolved.specialInstructions,
        quantity: nextQty,
      },
      { onConflict: 'session_id,menu_item_id,config_key' },
    )

    if (upsertErr) this._throwDbError(upsertErr, 'Failed to add item to cart.')
    return this._buildCartSummary(sessionId)
  }

  async setCartItemQuantity(sessionId, menuItemId, quantity, configKey = 'default') {
    await this.getSession(sessionId)

    if (quantity === 0) {
      return this.removeCartItem(sessionId, menuItemId, configKey)
    }

    const dish = await this.getMenuItemById(menuItemId)
    if (!dish.available) {
      throw new HttpError(409, 'ITEM_UNAVAILABLE', `${dish.name} is currently unavailable.`)
    }

    const resolved = resolveCartCustomization(dish, undefined, '', {
      applyDefaultsForRequired: true,
    })

    const { error } = await this.client.from('cart_items').upsert(
      {
        session_id: sessionId,
        menu_item_id: menuItemId,
        config_key: configKey,
        selected_options: configKey === 'default' ? resolved.selectedOptions : [],
        special_instructions: '',
        quantity,
      },
      { onConflict: 'session_id,menu_item_id,config_key' },
    )

    if (error) this._throwDbError(error, 'Failed to update cart item quantity.')
    return this._buildCartSummary(sessionId)
  }

  async setCartLineItemQuantity(sessionId, cartItemId, quantity) {
    await this.getSession(sessionId)

    const { data: row, error: fetchErr } = await this.client
      .from('cart_items')
      .select('id, menu_item_id')
      .eq('session_id', sessionId)
      .eq('id', cartItemId)
      .maybeSingle()

    if (fetchErr) this._throwDbError(fetchErr, 'Failed to load cart item.')
    if (!row) {
      throw new HttpError(404, 'CART_ITEM_NOT_FOUND', `Cart item ${cartItemId} was not found.`)
    }

    if (quantity === 0) {
      return this.removeCartLineItem(sessionId, cartItemId)
    }

    const dish = await this.getMenuItemById(row.menu_item_id)
    if (!dish.available) {
      throw new HttpError(409, 'ITEM_UNAVAILABLE', `${dish.name} is currently unavailable.`)
    }

    const { error } = await this.client
      .from('cart_items')
      .update({ quantity })
      .eq('session_id', sessionId)
      .eq('id', cartItemId)

    if (error) this._throwDbError(error, 'Failed to update cart line item quantity.')
    return this._buildCartSummary(sessionId)
  }

  async updateCartLineItem(sessionId, cartItemId, { quantity, selectedOptions, specialInstructions } = {}) {
    await this.getSession(sessionId)

    const { data: currentRow, error: fetchErr } = await this.client
      .from('cart_items')
      .select('id, menu_item_id, quantity, selected_options, special_instructions')
      .eq('session_id', sessionId)
      .eq('id', cartItemId)
      .maybeSingle()

    if (fetchErr) this._throwDbError(fetchErr, 'Failed to load cart item.')
    if (!currentRow) {
      throw new HttpError(404, 'CART_ITEM_NOT_FOUND', `Cart item ${cartItemId} was not found.`)
    }

    if (quantity === 0) {
      return this.removeCartLineItem(sessionId, cartItemId)
    }

    const dish = await this.getMenuItemById(currentRow.menu_item_id)
    if (!dish.available) {
      throw new HttpError(409, 'ITEM_UNAVAILABLE', `${dish.name} is currently unavailable.`)
    }

    const resolved = resolveCartCustomization(
      dish,
      selectedOptions !== undefined ? selectedOptions : currentRow.selected_options,
      specialInstructions !== undefined ? specialInstructions : currentRow.special_instructions,
      { applyDefaultsForRequired: false },
    )

    const nextQty = quantity !== undefined ? quantity : currentRow.quantity

    const { data: conflict, error: conflictErr } = await this.client
      .from('cart_items')
      .select('id, quantity')
      .eq('session_id', sessionId)
      .eq('menu_item_id', dish.id)
      .eq('config_key', resolved.configKey)
      .neq('id', cartItemId)
      .maybeSingle()

    if (conflictErr) this._throwDbError(conflictErr, 'Failed to inspect conflicting cart item.')

    if (conflict) {
      const mergedQty = conflict.quantity + nextQty
      if (mergedQty > 99) {
        throw new HttpError(400, 'INVALID_QUANTITY', 'Maximum quantity per item is 99.')
      }
      const { error: updateErr } = await this.client
        .from('cart_items')
        .update({ quantity: mergedQty })
        .eq('session_id', sessionId)
        .eq('id', conflict.id)
      if (updateErr) this._throwDbError(updateErr, 'Failed to merge customized cart item.')

      const { error: delErr } = await this.client
        .from('cart_items')
        .delete()
        .eq('session_id', sessionId)
        .eq('id', cartItemId)
      if (delErr) this._throwDbError(delErr, 'Failed to clean up replaced cart item.')
    } else {
      const { error: updateErr } = await this.client
        .from('cart_items')
        .update({
          config_key: resolved.configKey,
          selected_options: resolved.selectedOptions,
          special_instructions: resolved.specialInstructions,
          quantity: nextQty,
        })
        .eq('session_id', sessionId)
        .eq('id', cartItemId)
      if (updateErr) this._throwDbError(updateErr, 'Failed to update customized cart item.')
    }

    return this._buildCartSummary(sessionId)
  }

  async removeCartItem(sessionId, menuItemId, configKey = 'default') {
    await this.getSession(sessionId)
    const { error } = await this.client
      .from('cart_items')
      .delete()
      .eq('session_id', sessionId)
      .eq('menu_item_id', menuItemId)
      .eq('config_key', configKey)

    if (error) this._throwDbError(error, 'Failed to remove cart item.')
    return this._buildCartSummary(sessionId)
  }

  async removeCartLineItem(sessionId, cartItemId) {
    await this.getSession(sessionId)
    const { data, error } = await this.client
      .from('cart_items')
      .delete()
      .eq('session_id', sessionId)
      .eq('id', cartItemId)
      .select('id')

    if (error) this._throwDbError(error, 'Failed to remove cart line item.')
    if (!data || data.length === 0) {
      throw new HttpError(404, 'CART_ITEM_NOT_FOUND', `Cart item ${cartItemId} was not found.`)
    }
    return this._buildCartSummary(sessionId)
  }

  async clearCart(sessionId) {
    await this.getSession(sessionId)
    const { error } = await this.client.from('cart_items').delete().eq('session_id', sessionId)
    if (error) this._throwDbError(error, 'Failed to clear cart.')
    return this._buildCartSummary(sessionId)
  }

  async placeOrder({ sessionId, customerName, orderType }) {
    const { data, error } = await this.client.rpc('place_order_from_cart', {
      p_session_id: sessionId,
      p_customer_name: customerName ?? null,
      p_order_type: orderType ?? null,
    })

    if (error) {
      const msg = error.message || ''
      if (msg.includes('SESSION_NOT_FOUND')) {
        throw new HttpError(404, 'SESSION_NOT_FOUND', 'Customer session was not found.')
      }
      if (msg.includes('EMPTY_CART')) {
        throw new HttpError(400, 'EMPTY_CART', 'Cannot place an order with an empty cart.')
      }
      if (msg.includes('ITEM_UNAVAILABLE')) {
        throw new HttpError(409, 'ITEM_UNAVAILABLE', 'One or more cart items are currently unavailable.')
      }
      if (msg.includes('INVALID_ORDER_TYPE')) {
        throw new HttpError(400, 'INVALID_ORDER_TYPE', 'Invalid order type.')
      }
      this._throwDbError(error, 'Failed to place order.')
    }

    const promoCode = data.promoCode || null
    const promo = promoCode && PROMO_CODES[promoCode] ? PROMO_CODES[promoCode] : null
    const subtotal = Number(data.subtotal)
    const discountAmount = Number(data.discountAmount || 0)

    return {
      ...data,
      subtotal,
      promoCode,
      promoLabel: promo?.label || null,
      discountRate: promo?.discountRate || 0,
      discountAmount,
      taxableSubtotal: Number(Math.max(0, subtotal - discountAmount).toFixed(2)),
      taxRate: data.taxRate !== undefined ? Number(data.taxRate) : 0.05,
      taxAmount: Number(data.taxAmount || 0),
      totalAmount: Number(data.totalAmount),
      tableNumber:
        data.tableNumber || (data.orderType === 'Dine-in' ? 'Table 04' : 'Takeaway Counter'),
      estimatedPrepMinutes: data.estimatedPrepMinutes || 15,
      kitchenDelay: Boolean(data.kitchenDelay),
      serverNotified: Boolean(data.serverNotified),
      cancellationOutcome: data.cancellationOutcome || null,
      refundAmount: Number(data.refundAmount || 0),
      receivedAt: data.receivedAt || data.createdAt,
      preparingAt: data.preparingAt || null,
      readyAt: data.readyAt || null,
      cancelledAt: data.cancelledAt || null,
      items: (data.items || []).map((item) => ({
        ...item,
        unitPrice: Number(item.unitPrice),
        lineTotal: Number(item.lineTotal),
        itemStatus: item.itemStatus || 'queued',
        selectedOptions: Array.isArray(item.selectedOptions) ? item.selectedOptions : [],
        specialInstructions: item.specialInstructions || '',
      })),
    }
  }

  async getOrderById(orderId) {
    const { data, error } = await this.client
      .from('orders')
      .select('*, order_items(*)')
      .eq('id', orderId)
      .single()

    if (error) {
      if (error.code === 'PGRST116') {
        throw new HttpError(404, 'ORDER_NOT_FOUND', 'Order was not found.')
      }
      this._throwDbError(error, 'Failed to load order.')
    }

    return mapOrder(data)
  }

  async getOrdersBySession(sessionId) {
    await this.getSession(sessionId)
    const { data, error } = await this.client
      .from('orders')
      .select('*, order_items(*)')
      .eq('session_id', sessionId)
      .order('created_at', { ascending: false })

    if (error) this._throwDbError(error, 'Failed to load session orders.')
    return (data || []).map(mapOrder)
  }

  async updateOrderStatus(orderId, status) {
    const existing = await this.getOrderById(orderId)
    const now = new Date().toISOString()
    const patch = { status }

    if (status === 'preparing') {
      if (!existing.preparingAt) patch.preparing_at = now
      await this.client
        .from('order_items')
        .update({ item_status: 'preparing' })
        .eq('order_id', orderId)
        .eq('item_status', 'queued')
    } else if (status === 'ready') {
      if (!existing.preparingAt) patch.preparing_at = now
      if (!existing.readyAt) patch.ready_at = now
      patch.kitchen_delay = false
      await this.client
        .from('order_items')
        .update({ item_status: 'ready' })
        .eq('order_id', orderId)
        .neq('item_status', 'cancelled')
    } else if (status === 'cancelled') {
      patch.cancelled_at = now
      await this.client
        .from('order_items')
        .update({ item_status: 'cancelled' })
        .eq('order_id', orderId)
    }

    const { data, error } = await this.client
      .from('orders')
      .update(patch)
      .eq('id', orderId)
      .select('*, order_items(*)')
      .single()

    if (error) {
      if (error.code === 'PGRST116') {
        throw new HttpError(404, 'ORDER_NOT_FOUND', 'Order was not found.')
      }
      this._throwDbError(error, 'Failed to update order status.')
    }

    return mapOrder(data)
  }

  async updateOrderKitchen(orderId, { action, itemId } = {}) {
    const existing = await this.getOrderById(orderId)
    const now = new Date().toISOString()

    if (action === 'notify_server') {
      const { data, error } = await this.client
        .from('orders')
        .update({ server_notified: true })
        .eq('id', orderId)
        .select('*, order_items(*)')
        .single()
      if (error) this._throwDbError(error, 'Failed to notify floor staff.')
      return mapOrder(data)
    }

    if (existing.status === 'cancelled' || existing.status === 'completed') {
      throw new HttpError(409, 'ORDER_CLOSED', `Cannot modify closed order (${existing.status}).`)
    }

    if (action === 'start_item') {
      const target =
        itemId !== undefined
          ? existing.items.find((i) => i.id === Number(itemId) && i.itemStatus !== 'cancelled')
          : existing.items.find((i) => i.itemStatus === 'queued')
      if (target) {
        const { error: itemErr } = await this.client
          .from('order_items')
          .update({ item_status: 'preparing' })
          .eq('order_id', orderId)
          .eq('id', target.id)
        if (itemErr) this._throwDbError(itemErr, 'Failed to update order item status.')
        const patch = { status: 'preparing' }
        if (!existing.preparingAt) patch.preparing_at = now
        const { error: ordErr } = await this.client.from('orders').update(patch).eq('id', orderId)
        if (ordErr) this._throwDbError(ordErr, 'Failed to update order status.')
      }
      return this.getOrderById(orderId)
    }

    if (action === 'start_all') {
      return this.updateOrderStatus(orderId, 'preparing')
    }

    if (action === 'toggle_delay') {
      const nextDelay = !existing.kitchenDelay
      const nextEta = computeEstimatedPrepMinutes(existing.items, nextDelay)
      const { data, error } = await this.client
        .from('orders')
        .update({ kitchen_delay: nextDelay, estimated_prep_minutes: nextEta })
        .eq('id', orderId)
        .select('*, order_items(*)')
        .single()
      if (error) this._throwDbError(error, 'Failed to update kitchen delay status.')
      return mapOrder(data)
    }

    if (action === 'mark_ready') {
      return this.updateOrderStatus(orderId, 'ready')
    }

    throw new HttpError(400, 'INVALID_KITCHEN_ACTION', 'Unsupported kitchen action.')
  }

  async cancelOrder(orderId) {
    const existing = await this.getOrderById(orderId)
    if (existing.status === 'ready' || existing.status === 'completed') {
      throw new HttpError(
        409,
        'CANCELLATION_UNAVAILABLE',
        'Order has already been prepared and cannot be cancelled.',
      )
    }

    const now = new Date().toISOString()
    const evaluation = evaluatePartialOrFullCancellation(existing, now)
    if (!evaluation) {
      const keptItems = existing.items.filter((i) => i.itemStatus !== 'cancelled')
      return {
        outcome: 'unavailable',
        reason: 'already_preparing',
        message: 'This order is already being prepared and cannot be cancelled.',
        order: existing,
        cancelledItems: [],
        keptItems,
        refundCalculation: null,
      }
    }

    const { error: itemErr } = await this.client
      .from('order_items')
      .update({ item_status: 'cancelled' })
      .eq('order_id', orderId)
      .in('id', evaluation.cancelledItemIds)
    if (itemErr) this._throwDbError(itemErr, 'Failed to cancel eligible order items.')

    const patch = {
      status: evaluation.orderPatch.status,
      cancellation_outcome: evaluation.orderPatch.cancellationOutcome,
      refund_amount: evaluation.orderPatch.refundAmount,
    }
    if (evaluation.orderPatch.cancelledAt) patch.cancelled_at = evaluation.orderPatch.cancelledAt
    if (evaluation.orderPatch.preparingAt) patch.preparing_at = evaluation.orderPatch.preparingAt
    if (evaluation.orderPatch.itemCount !== undefined) {
      patch.item_count = evaluation.orderPatch.itemCount
      patch.subtotal = evaluation.orderPatch.subtotal
      patch.discount_amount = evaluation.orderPatch.discountAmount
      patch.tax_amount = evaluation.orderPatch.taxAmount
      patch.total_amount = evaluation.orderPatch.totalAmount
      patch.estimated_prep_minutes = evaluation.orderPatch.estimatedPrepMinutes
    }

    const { data, error } = await this.client
      .from('orders')
      .update(patch)
      .eq('id', orderId)
      .select('*, order_items(*)')
      .single()
    if (error) this._throwDbError(error, 'Failed to update cancelled order.')

    const updatedOrder = mapOrder(data)
    const cancelledIdSet = new Set(evaluation.cancelledItemIds)
    return {
      outcome: evaluation.outcome,
      order: updatedOrder,
      cancelledItems: updatedOrder.items.filter((i) => cancelledIdSet.has(i.id)),
      keptItems: updatedOrder.items.filter((i) => i.itemStatus !== 'cancelled'),
      refundCalculation: evaluation.refundCalculation,
    }
  }
}
