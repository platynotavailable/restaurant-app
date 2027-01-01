import {
  staticAddCartItem,
  staticApplyPromoCode,
  staticCancelOrder,
  staticFetchCart,
  staticFetchMenu,
  staticFetchOrderById,
  staticFetchOrdersBySession,
  staticFetchSession,
  staticPlaceOrder,
  staticRemovePromoCode,
  staticSaveSession,
  staticUpdateCartItemQuantity,
  staticUpdateCartLineItem,
  staticUpdateCartLineItemQuantity,
  staticUpdateOrderKitchen,
  staticUpdateOrderStatus,
} from './staticStore'

const IS_STATIC_MODE = import.meta.env.VITE_STATIC_MODE === 'true'

export class ApiError extends Error {
  constructor(message, { status = 500, code = 'API_ERROR' } = {}) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.code = code
  }
}

async function request(path, { method = 'GET', body, sessionId } = {}) {
  const headers = {}
  if (body !== undefined) {
    headers['Content-Type'] = 'application/json'
  }
  if (sessionId) {
    headers['x-session-id'] = sessionId
  }

  const response = await fetch(path, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  })

  let payload = null
  try {
    payload = await response.json()
  } catch {
    payload = null
  }

  if (!response.ok) {
    const message = payload?.error?.message || `Request failed (${response.status})`
    const code = payload?.error?.code || 'API_ERROR'
    throw new ApiError(message, { status: response.status, code })
  }

  return payload
}

export function fetchMenu() {
  if (IS_STATIC_MODE) return staticFetchMenu()
  return request('/api/menu')
}

export async function saveSession({ sessionId, customerName, orderType }) {
  if (IS_STATIC_MODE) return staticSaveSession({ sessionId, customerName, orderType })
  const data = await request('/api/sessions', {
    method: 'POST',
    body: { sessionId, customerName, orderType },
  })
  return data.session
}

export async function fetchSession(sessionId) {
  if (IS_STATIC_MODE) return staticFetchSession(sessionId)
  const data = await request(`/api/sessions/${encodeURIComponent(sessionId)}`, {
    sessionId,
  })
  return data.session
}

export async function fetchCart(sessionId) {
  if (IS_STATIC_MODE) return staticFetchCart(sessionId)
  const data = await request('/api/cart', { sessionId })
  return data.cart
}

export async function applyPromoCode(sessionId, promoCode) {
  if (IS_STATIC_MODE) return staticApplyPromoCode(sessionId, promoCode)
  const data = await request('/api/cart/promo', {
    method: 'POST',
    sessionId,
    body: { promoCode },
  })
  return data.cart
}

export async function removePromoCode(sessionId) {
  if (IS_STATIC_MODE) return staticRemovePromoCode(sessionId)
  const data = await request('/api/cart/promo', {
    method: 'DELETE',
    sessionId,
  })
  return data.cart
}

export async function addCartItem(
  sessionId,
  menuItemId,
  quantity = 1,
  { selectedOptions, specialInstructions } = {},
) {
  if (IS_STATIC_MODE) {
    return staticAddCartItem(sessionId, menuItemId, quantity, {
      selectedOptions,
      specialInstructions,
    })
  }
  const body = { menuItemId, quantity }
  if (selectedOptions !== undefined) body.selectedOptions = selectedOptions
  if (specialInstructions !== undefined) body.specialInstructions = specialInstructions
  const data = await request('/api/cart/items', {
    method: 'POST',
    sessionId,
    body,
  })
  return data.cart
}

export async function updateCartItemQuantity(sessionId, menuItemId, quantity, configKey) {
  if (IS_STATIC_MODE) {
    return staticUpdateCartItemQuantity(sessionId, menuItemId, quantity, configKey)
  }
  const body = { quantity }
  if (configKey !== undefined) body.configKey = configKey
  const data = await request(`/api/cart/items/${encodeURIComponent(menuItemId)}`, {
    method: 'PATCH',
    sessionId,
    body,
  })
  return data.cart
}

export async function updateCartLineItemQuantity(sessionId, cartItemId, quantity) {
  if (IS_STATIC_MODE) {
    return staticUpdateCartLineItemQuantity(sessionId, cartItemId, quantity)
  }
  const data = await request(`/api/cart/line-items/${encodeURIComponent(cartItemId)}`, {
    method: 'PATCH',
    sessionId,
    body: { quantity },
  })
  return data.cart
}

export async function updateCartLineItem(
  sessionId,
  cartItemId,
  { quantity, selectedOptions, specialInstructions } = {},
) {
  if (IS_STATIC_MODE) {
    return staticUpdateCartLineItem(sessionId, cartItemId, {
      quantity,
      selectedOptions,
      specialInstructions,
    })
  }
  const data = await request(`/api/cart/line-items/${encodeURIComponent(cartItemId)}`, {
    method: 'PUT',
    sessionId,
    body: { quantity, selectedOptions, specialInstructions },
  })
  return data.cart
}

export async function placeOrder(sessionId, { customerName, orderType }) {
  if (IS_STATIC_MODE) return staticPlaceOrder(sessionId, { customerName, orderType })
  const data = await request('/api/orders', {
    method: 'POST',
    sessionId,
    body: { customerName, orderType },
  })
  return data.order
}

export async function fetchOrdersBySession(sessionId) {
  if (IS_STATIC_MODE) return staticFetchOrdersBySession(sessionId)
  const data = await request('/api/orders', { sessionId })
  return data.orders
}

export async function fetchOrderById(sessionId, orderId) {
  if (IS_STATIC_MODE) return staticFetchOrderById(sessionId, orderId)
  const data = await request(`/api/orders/${encodeURIComponent(orderId)}`, {
    sessionId,
  })
  return data.order
}

export async function updateOrderStatus(orderId, status) {
  if (IS_STATIC_MODE) return staticUpdateOrderStatus(orderId, status)
  const data = await request(`/api/orders/${encodeURIComponent(orderId)}/status`, {
    method: 'PATCH',
    body: { status },
  })
  return data.order
}

export async function updateOrderKitchen(orderId, { action, itemId } = {}) {
  if (IS_STATIC_MODE) return staticUpdateOrderKitchen(orderId, { action, itemId })
  const data = await request(`/api/orders/${encodeURIComponent(orderId)}/kitchen`, {
    method: 'PATCH',
    body: { action, itemId },
  })
  return data.order
}

export async function cancelOrder(sessionId, orderId) {
  if (IS_STATIC_MODE) return staticCancelOrder(sessionId, orderId)
  return request(`/api/orders/${encodeURIComponent(orderId)}/cancel`, {
    method: 'POST',
    sessionId,
    body: {},
  })
}
