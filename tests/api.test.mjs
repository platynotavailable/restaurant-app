import assert from 'node:assert/strict'
import { after, before, describe, it } from 'node:test'
import { createApp } from '../server/app.js'
import { MemoryStore } from '../server/stores/memoryStore.js'
import { SupabaseStore } from '../server/stores/supabaseStore.js'
import {
  staticAddCartItem,
  staticApplyPromoCode,
  staticCancelOrder,
  staticFetchMenu,
  staticFetchOrderById,
  staticPlaceOrder,
  staticRemovePromoCode,
  staticSaveSession,
  staticUpdateCartLineItem,
  staticUpdateOrderKitchen,
} from '../src/api/staticStore.js'

let server
let baseUrl

async function api(path, { method = 'GET', body, headers = {} } = {}) {
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...headers,
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  })
  const data = await res.json()
  return { status: res.status, data }
}

describe('Forage & Leaf Backend API', () => {
  before(async () => {
    const store = new MemoryStore()
    const app = createApp(store, {
      databaseMode: 'memory-fallback',
      supabaseConfigured: false,
      corsOrigins: ['http://localhost:5173'],
    })
    await new Promise((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        const addr = server.address()
        baseUrl = `http://127.0.0.1:${addr.port}`
        resolve()
      })
    })
  })

  after(async () => {
    if (server) {
      await new Promise((resolve) => server.close(resolve))
    }
  })

  it('exports SupabaseStore class cleanly', () => {
    assert.equal(typeof SupabaseStore, 'function')
  })

  it('returns health check metadata', async () => {
    const { status, data } = await api('/api/health')
    assert.equal(status, 200)
    assert.equal(data.ok, true)
    assert.equal(data.databaseMode, 'memory-fallback')
    assert.equal(data.supabaseConfigured, false)
  })

  it('retrieves menu categories, subcategories, detail metadata, and filtered items', async () => {
    const full = await api('/api/menu')
    assert.equal(full.status, 200)
    assert.equal(full.data.categories.length, 4)
    assert.equal(full.data.items.length, 18)
    assert.equal(full.data.subcategoriesByCategory.Mains.length, 3)

    const breakfast = await api('/api/menu?category=Mains&subcategory=Breakfast%20%26%20Eggs')
    assert.equal(breakfast.status, 200)
    assert.equal(breakfast.data.items.length, 5)
    assert.ok(breakfast.data.items.every((item) => item.subcategory === 'Breakfast & Eggs'))

    const search = await api('/api/menu?search=truffle')
    assert.equal(search.status, 200)
    assert.equal(search.data.items.length, 3)
    assert.ok(search.data.items.some((item) => item.name === 'Truffle Fries'))

    const dietarySearch = await api('/api/menu?search=%20vegan%20avocado%20')
    assert.equal(dietarySearch.status, 200)
    assert.ok(dietarySearch.data.items.some((item) => item.name === 'Avocado on Toast'))

    // Unavailable items remain listed in menu metadata so the UI can mark them unavailable,
    // while cart endpoints reject additions with 409 ITEM_UNAVAILABLE
    const localStore = new MemoryStore()
    localStore.menuItems[2].available = false
    const menuWithUnavailable = await localStore.getMenu()
    assert.equal(menuWithUnavailable.items.length, 18)
    assert.equal(menuWithUnavailable.items.find((m) => m.id === 3).available, false)
    const unavailSess = await localStore.createOrUpdateSession({ orderType: 'Dine-in' })
    await assert.rejects(
      () => localStore.addCartItem(unavailSess.id, 3, 1),
      (err) => err.status === 409 && err.code === 'ITEM_UNAVAILABLE',
    )

    const single = await api('/api/menu/4')
    assert.equal(single.status, 200)
    assert.equal(single.data.item.name, 'Turkish Eggs')
    assert.equal(single.data.item.price, 580)
    assert.equal(single.data.item.veg, false)
    assert.equal(single.data.item.servingInfo, 'Serves 1')
    assert.equal(single.data.item.featuredIngredients.length, 4)

    const customizable = await api('/api/menu/7')
    assert.equal(customizable.status, 200)
    assert.equal(customizable.data.item.name, 'Avocado on Toast')
    assert.equal(customizable.data.item.customizationGroups.length, 4)
    assert.ok(customizable.data.item.dietaryTags.includes('Vegan'))
    assert.ok(Array.isArray(customizable.data.item.allergens))

    const invalid = await api('/api/menu/abc')
    assert.equal(invalid.status, 400)
    assert.equal(invalid.data.error.code, 'INVALID_MENU_ITEM_ID')

    const missing = await api('/api/menu/9999')
    assert.equal(missing.status, 404)
  })

  it('validates and persists customer sessions, cart customizations, and order placement', async () => {
    const badSession = await api('/api/sessions', {
      method: 'POST',
      body: { customerName: 'Alex', orderType: 'Delivery' },
    })
    assert.equal(badSession.status, 400)
    assert.equal(badSession.data.error.code, 'INVALID_ORDER_TYPE')

    const created = await api('/api/sessions', {
      method: 'POST',
      body: { customerName: '  Maya  ', orderType: 'Takeaway' },
    })
    assert.equal(created.status, 201)
    const sessionId = created.data.session.id
    assert.equal(created.data.session.customerName, 'Maya')
    assert.equal(created.data.session.orderType, 'Takeaway')

    const sessionHeaders = { 'x-session-id': sessionId }

    // Empty cart cannot place an order
    const emptyOrder = await api('/api/orders', {
      method: 'POST',
      headers: sessionHeaders,
      body: {},
    })
    assert.equal(emptyOrder.status, 400)
    assert.equal(emptyOrder.data.error.code, 'EMPTY_CART')

    // Explicit empty selection rejects when dish has required group
    const missingRequired = await api('/api/cart/items', {
      method: 'POST',
      headers: sessionHeaders,
      body: { menuItemId: 7, quantity: 1, selectedOptions: [] },
    })
    assert.equal(missingRequired.status, 400)
    assert.equal(missingRequired.data.error.code, 'MISSING_REQUIRED_OPTION')

    // Rejects exceeding maxSelect limit on multi-select group (Breakfast Sides maxSelect = 3)
    const tooManySides = await api('/api/cart/items', {
      method: 'POST',
      headers: sessionHeaders,
      body: {
        menuItemId: 7,
        quantity: 1,
        selectedOptions: [
          { groupId: 'bread-choice', optionId: 'ciabatta' },
          { groupId: 'dietary-prep', optionId: 'regular-vegan' },
          { groupId: 'breakfast-sides', optionId: 'extra-toast' },
          { groupId: 'breakfast-sides', optionId: 'sourdough-bread' },
          { groupId: 'breakfast-sides', optionId: 'hash-browns' },
          { groupId: 'breakfast-sides', optionId: 'baked-beans' },
        ],
      },
    })
    assert.equal(tooManySides.status, 400)
    assert.equal(tooManySides.data.error.code, 'MAX_SELECTION_EXCEEDED')

    // Quick-add Hummus (₹415) x 2 => subtotal ₹830, 5% GST ₹41.50, total ₹871.50
    const add1 = await api('/api/cart/items', {
      method: 'POST',
      headers: sessionHeaders,
      body: { menuItemId: 1, quantity: 2 },
    })
    assert.equal(add1.status, 201)
    assert.equal(add1.data.cart.itemCount, 2)
    assert.equal(add1.data.cart.subtotal, 830)
    assert.equal(add1.data.cart.taxAmount, 41.5)
    assert.equal(add1.data.cart.totalAmount, 871.5)
    assert.equal(add1.data.cart.items[0].selectedOptions[0].label, 'Pita')

    // Customized Avocado on Toast (₹730 + Goat Cheese ₹155 + Poached Egg ₹30 = ₹915) => subtotal ₹1745
    const addCustom = await api('/api/cart/items', {
      method: 'POST',
      headers: sessionHeaders,
      body: {
        menuItemId: 7,
        quantity: 1,
        selectedOptions: [
          { groupId: 'bread-choice', optionId: 'ciabatta' },
          { groupId: 'dietary-prep', optionId: 'regular-vegan' },
          { groupId: 'avocado-addons', optionId: 'goat-cheese' },
          { groupId: 'avocado-addons', optionId: 'poached-egg' },
        ],
        specialInstructions: 'Extra toasted please',
      },
    })
    assert.equal(addCustom.status, 201)
    assert.equal(addCustom.data.cart.itemCount, 3)
    assert.equal(addCustom.data.cart.subtotal, 1745)
    assert.equal(addCustom.data.cart.taxAmount, 87.25)
    assert.equal(addCustom.data.cart.totalAmount, 1832.25)
    const customLineItem = addCustom.data.cart.items.find((item) => item.menuItemId === 7)
    assert.ok(customLineItem)
    assert.equal(customLineItem.unitPrice, 915)
    assert.equal(customLineItem.specialInstructions, 'Extra toasted please')

    // Invalid quantity rejected
    const badQty = await api('/api/cart/items/1', {
      method: 'PATCH',
      headers: sessionHeaders,
      body: { quantity: 150 },
    })
    assert.equal(badQty.status, 400)

    // Update Hummus quantity to 1 => subtotal ₹415 + ₹915 = ₹1330
    const updated = await api('/api/cart/items/1', {
      method: 'PATCH',
      headers: sessionHeaders,
      body: { quantity: 1 },
    })
    assert.equal(updated.status, 200)
    assert.equal(updated.data.cart.itemCount, 2)
    assert.equal(updated.data.cart.subtotal, 1330)
    assert.equal(updated.data.cart.taxAmount, 66.5)
    assert.equal(updated.data.cart.totalAmount, 1396.5)

    // Edit customized line item options & quantity via PUT (add Hash Browns +₹70 => ₹985 x 2 = ₹1970)
    const editedCustom = await api(`/api/cart/line-items/${customLineItem.id}`, {
      method: 'PUT',
      headers: sessionHeaders,
      body: {
        quantity: 2,
        selectedOptions: [
          { groupId: 'bread-choice', optionId: 'ciabatta' },
          { groupId: 'dietary-prep', optionId: 'jain' },
          { groupId: 'avocado-addons', optionId: 'goat-cheese' },
          { groupId: 'avocado-addons', optionId: 'poached-egg' },
          { groupId: 'breakfast-sides', optionId: 'hash-browns' },
        ],
        specialInstructions: 'Well done toast',
      },
    })
    assert.equal(editedCustom.status, 200)
    assert.equal(editedCustom.data.cart.itemCount, 3)
    assert.equal(editedCustom.data.cart.subtotal, 415 + 1970)

    // Reject invalid promo code, then apply HARVEST15 (15% off ₹2385 = ₹357.75, taxable ₹2027.25, 5% GST ₹101.36, total ₹2128.61)
    const badPromo = await api('/api/cart/promo', {
      method: 'POST',
      headers: sessionHeaders,
      body: { promoCode: 'FAKE99' },
    })
    assert.equal(badPromo.status, 400)
    assert.equal(badPromo.data.error.code, 'INVALID_PROMO_CODE')

    const appliedPromo = await api('/api/cart/promo', {
      method: 'POST',
      headers: sessionHeaders,
      body: { promoCode: 'harvest15' },
    })
    assert.equal(appliedPromo.status, 200)
    assert.equal(appliedPromo.data.cart.promoCode, 'HARVEST15')
    assert.equal(appliedPromo.data.cart.discountAmount, 357.75)
    assert.equal(appliedPromo.data.cart.taxAmount, 101.36)
    assert.equal(appliedPromo.data.cart.totalAmount, 2128.61)

    // Place order and verify pricing + customization snapshots
    const placed = await api('/api/orders', {
      method: 'POST',
      headers: sessionHeaders,
      body: { customerName: 'Maya', orderType: 'Takeaway' },
    })
    assert.equal(placed.status, 201)
    const order = placed.data.order
    assert.match(order.orderNumber, /^FL-\d+$/)
    assert.equal(order.status, 'received')
    assert.equal(order.itemCount, 3)
    assert.equal(order.subtotal, 2385)
    assert.equal(order.promoCode, 'HARVEST15')
    assert.equal(order.discountAmount, 357.75)
    assert.equal(order.taxAmount, 101.36)
    assert.equal(order.totalAmount, 2128.61)
    assert.equal(order.items.length, 2)
    assert.equal(order.items[1].unitPrice, 985)
    assert.equal(order.items[1].specialInstructions, 'Well done toast')
    assert.equal(order.items[1].selectedOptions.length, 5)

    // Cart should now be empty
    const cartAfter = await api('/api/cart', { headers: sessionHeaders })
    assert.equal(cartAfter.status, 200)
    assert.equal(cartAfter.data.cart.itemCount, 0)

    // Update order status and kitchen progression
    const statusUpdate = await api(`/api/${'orders'}/${order.id}/status`, {
      method: 'PATCH',
      body: { status: 'preparing' },
    })
    assert.equal(statusUpdate.status, 200)
    assert.equal(statusUpdate.data.order.status, 'preparing')
    assert.ok(statusUpdate.data.order.items.every((item) => item.itemStatus === 'preparing'))

    const delayToggle = await api(`/api/orders/${order.id}/kitchen`, {
      method: 'PATCH',
      body: { action: 'toggle_delay' },
    })
    assert.equal(delayToggle.status, 200)
    assert.equal(delayToggle.data.order.kitchenDelay, true)

    const notifyRes = await api(`/api/orders/${order.id}/kitchen`, {
      method: 'PATCH',
      body: { action: 'notify_server' },
    })
    assert.equal(notifyRes.status, 200)
    assert.equal(notifyRes.data.order.serverNotified, true)

    const fetched = await api(`/api/orders/${order.id}`, { headers: sessionHeaders })
    assert.equal(fetched.status, 200)
    assert.equal(fetched.data.order.status, 'preparing')
    assert.equal(fetched.data.order.kitchenDelay, true)

    // Other session cannot read order
    const otherSession = await api('/api/sessions', { method: 'POST', body: {} })
    const forbidden = await api(`/api/orders/${order.id}`, {
      headers: { 'x-session-id': otherSession.data.session.id },
    })
    assert.equal(forbidden.status, 403)

    // Scenario A: Full cancellation of a newly placed (queued) order
    await api('/api/cart/items', {
      method: 'POST',
      headers: sessionHeaders,
      body: { menuItemId: 3, quantity: 1 },
    })
    const queuedOrderRes = await api('/api/orders', {
      method: 'POST',
      headers: sessionHeaders,
      body: { customerName: 'Maya', orderType: 'Dine-in' },
    })
    const queuedOrder = queuedOrderRes.data.order
    assert.equal(queuedOrder.status, 'received')
    assert.equal(queuedOrder.subtotal, 590)
    assert.equal(queuedOrder.taxAmount, 29.5)
    assert.equal(queuedOrder.totalAmount, 619.5)

    const cancelFullRes = await api(`/api/orders/${queuedOrder.id}/cancel`, {
      method: 'POST',
      headers: sessionHeaders,
      body: {},
    })
    assert.equal(cancelFullRes.status, 200)
    assert.equal(cancelFullRes.data.outcome, 'full')
    assert.equal(cancelFullRes.data.order.status, 'cancelled')
    assert.equal(cancelFullRes.data.refundCalculation.refundTotal, 619.5)
    assert.ok(cancelFullRes.data.cancelledItems.every((i) => i.itemStatus === 'cancelled'))

    // Scenario B: Partial cancellation when 1 item is preparing and 1 item is still queued
    await api('/api/cart/items', {
      method: 'POST',
      headers: sessionHeaders,
      body: { menuItemId: 1, quantity: 1 }, // Hummus ₹415
    })
    await api('/api/cart/items', {
      method: 'POST',
      headers: sessionHeaders,
      body: { menuItemId: 3, quantity: 1 }, // Truffle Fries ₹590
    })
    const multiOrderRes = await api('/api/orders', {
      method: 'POST',
      headers: sessionHeaders,
      body: { customerName: 'Maya', orderType: 'Dine-in' },
    })
    const multiOrder = multiOrderRes.data.order
    assert.equal(multiOrder.items.length, 2)
    assert.equal(multiOrder.subtotal, 1005)
    assert.equal(multiOrder.totalAmount, 1055.25)

    // Kitchen starts preparing first item only
    await api(`/api/orders/${multiOrder.id}/kitchen`, {
      method: 'PATCH',
      body: { action: 'start_item', itemId: multiOrder.items[0].id },
    })
    const cancelPartialRes = await api(`/api/orders/${multiOrder.id}/cancel`, {
      method: 'POST',
      headers: sessionHeaders,
      body: {},
    })
    assert.equal(cancelPartialRes.status, 200)
    assert.equal(cancelPartialRes.data.outcome, 'partial')
    assert.equal(cancelPartialRes.data.cancelledItems.length, 1)
    assert.equal(cancelPartialRes.data.keptItems.length, 1)
    assert.equal(cancelPartialRes.data.order.status, 'preparing')
    assert.equal(cancelPartialRes.data.order.subtotal, 415)
    assert.equal(cancelPartialRes.data.order.taxAmount, 20.75)
    assert.equal(cancelPartialRes.data.order.totalAmount, 435.75)
    assert.equal(cancelPartialRes.data.refundCalculation.refundTotal, 619.5)

    // Scenario C: Cancellation unavailable once all remaining items are already preparing
    const cancelUnavailableRes = await api(`/api/orders/${multiOrder.id}/cancel`, {
      method: 'POST',
      headers: sessionHeaders,
      body: {},
    })
    assert.equal(cancelUnavailableRes.status, 200)
    assert.equal(cancelUnavailableRes.data.outcome, 'unavailable')
    assert.equal(cancelUnavailableRes.data.reason, 'already_preparing')
    assert.equal(cancelUnavailableRes.data.order.status, 'preparing')
    assert.equal(cancelUnavailableRes.data.keptItems.length, 1)

    // Scenario Ready for Table: mark ready, preserve cancelled items, and block cancellation
    const readyRes = await api(`/api/orders/${multiOrder.id}/kitchen`, {
      method: 'PATCH',
      body: { action: 'mark_ready' },
    })
    assert.equal(readyRes.status, 200)
    assert.equal(readyRes.data.order.status, 'ready')
    assert.equal(readyRes.data.order.items[0].itemStatus, 'ready')
    assert.equal(readyRes.data.order.items[1].itemStatus, 'cancelled')

    const cancelWhenReady = await api(`/api/orders/${multiOrder.id}/cancel`, {
      method: 'POST',
      headers: sessionHeaders,
      body: {},
    })
    assert.equal(cancelWhenReady.status, 409)
    assert.equal(cancelWhenReady.data.error.code, 'CANCELLATION_UNAVAILABLE')
  })

  it('supports static fallback mode using localStorage for GitHub Pages hosting', async () => {
    const storageMap = new Map()
    globalThis.localStorage = {
      getItem: (k) => (storageMap.has(k) ? storageMap.get(k) : null),
      setItem: (k, v) => storageMap.set(k, String(v)),
      removeItem: (k) => storageMap.delete(k),
    }

    try {
      const menu = await staticFetchMenu()
      assert.equal(menu.items.length, 18)

      const session = await staticSaveSession({ customerName: 'Riya', orderType: 'Dine-in' })
      const cart = await staticAddCartItem(session.id, 7, 1, {
        selectedOptions: [
          { groupId: 'bread-choice', optionId: 'ciabatta' },
          { groupId: 'dietary-prep', optionId: 'regular-vegan' },
          { groupId: 'avocado-addons', optionId: 'goat-cheese' },
        ],
        specialInstructions: 'No pepper',
      })
      assert.equal(cart.subtotal, 885)
      assert.equal(cart.taxAmount, 44.25)
      assert.equal(cart.totalAmount, 929.25)

      const edited = await staticUpdateCartLineItem(session.id, cart.items[0].id, {
        quantity: 2,
        selectedOptions: [
          { groupId: 'bread-choice', optionId: 'sourdough-toast' },
          { groupId: 'dietary-prep', optionId: 'jain' },
          { groupId: 'avocado-addons', optionId: 'goat-cheese' },
          { groupId: 'breakfast-sides', optionId: 'hash-browns' },
        ],
        specialInstructions: 'Cut in half',
      })
      assert.equal(edited.subtotal, (730 + 155 + 70) * 2)

      const withPromo = await staticApplyPromoCode(session.id, 'FORAGE10')
      assert.equal(withPromo.discountAmount, 191)
      const clearedPromo = await staticRemovePromoCode(session.id)
      assert.equal(clearedPromo.promoCode, null)
      assert.equal(clearedPromo.discountAmount, 0)

      const order = await staticPlaceOrder(session.id, {
        customerName: 'Riya',
        orderType: 'Dine-in',
      })
      assert.equal(order.subtotal, 1910)
      assert.equal(order.taxAmount, 95.5)
      assert.equal(order.totalAmount, 2005.5)
      assert.equal(order.items[0].specialInstructions, 'Cut in half')

      const loaded = await staticFetchOrderById(session.id, order.id)
      assert.equal(loaded.orderNumber, order.orderNumber)

      // Static mode partial -> unavailable -> ready verification
      await staticAddCartItem(session.id, 1, 1)
      await staticAddCartItem(session.id, 3, 1)
      const staticMulti = await staticPlaceOrder(session.id, {
        customerName: 'Riya',
        orderType: 'Dine-in',
      })
      await staticUpdateOrderKitchen(staticMulti.id, {
        action: 'start_item',
        itemId: staticMulti.items[0].id,
      })
      const staticPartial = await staticCancelOrder(session.id, staticMulti.id)
      assert.equal(staticPartial.outcome, 'partial')
      assert.equal(staticPartial.order.totalAmount, 435.75)

      const staticUnavail = await staticCancelOrder(session.id, staticMulti.id)
      assert.equal(staticUnavail.outcome, 'unavailable')

      const staticReady = await staticUpdateOrderKitchen(staticMulti.id, { action: 'mark_ready' })
      assert.equal(staticReady.status, 'ready')
    } finally {
      delete globalThis.localStorage
    }
  })
})
