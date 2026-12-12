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
  return request('/api/menu')
}

export async function saveSession({ sessionId, customerName, orderType }) {
  const data = await request('/api/sessions', {
    method: 'POST',
    body: { sessionId, customerName, orderType },
  })
  return data.session
}

export async function fetchSession(sessionId) {
  const data = await request(`/api/sessions/${encodeURIComponent(sessionId)}`, {
    sessionId,
  })
  return data.session
}

export async function fetchCart(sessionId) {
  const data = await request('/api/cart', { sessionId })
  return data.cart
}

export async function addCartItem(
  sessionId,
  menuItemId,
  quantity = 1,
  { selectedOptions, specialInstructions } = {},
) {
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
  const data = await request(`/api/cart/line-items/${encodeURIComponent(cartItemId)}`, {
    method: 'PATCH',
    sessionId,
    body: { quantity },
  })
  return data.cart
}

export async function placeOrder(sessionId, { customerName, orderType }) {
  const data = await request('/api/orders', {
    method: 'POST',
    sessionId,
    body: { customerName, orderType },
  })
  return data.order
}

export async function fetchOrdersBySession(sessionId) {
  const data = await request('/api/orders', { sessionId })
  return data.orders
}

export async function fetchOrderById(sessionId, orderId) {
  const data = await request(`/api/orders/${encodeURIComponent(orderId)}`, {
    sessionId,
  })
  return data.order
}
