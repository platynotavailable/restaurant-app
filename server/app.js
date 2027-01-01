import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import cors from 'cors'
import express from 'express'
import {
  HttpError,
  isValidUuid,
  normalizeCustomerName,
  parseCartItemId,
  parseMenuItemId,
  requireUuid,
  validateOrderStatus,
  validateOrderType,
  validateQuantity,
} from './validation.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const distDir = path.resolve(__dirname, '..', 'dist')

function asyncHandler(fn) {
  return (req, res, next) => {
    Promise.resolve(fn(req, res, next)).catch(next)
  }
}

function getSessionIdFromRequest(req) {
  const raw = req.get('x-session-id') || req.query.sessionId || req.body?.sessionId
  return requireUuid(raw, 'sessionId')
}

export function createApp(store, { databaseMode = 'memory-fallback', supabaseConfigured = false, corsOrigins = [] } = {}) {
  const app = express()

  app.use(
    '/api',
    cors((req, callback) => {
      const origin = req.get('origin')
      const selfOrigin = req.get('host') ? `${req.protocol}://${req.get('host')}` : ''
      if (!origin || origin === selfOrigin || corsOrigins.length === 0 || corsOrigins.includes(origin)) {
        callback(null, { origin: true })
        return
      }
      callback(new HttpError(403, 'CORS_DENIED', 'Origin is not allowed by CORS policy.'))
    }),
  )
  app.use(express.json({ limit: '64kb' }))

  // Health & mode status (never leaks credentials)
  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      service: 'forage-and-leaf-api',
      databaseMode,
      supabaseConfigured,
    })
  })

  // Menu retrieval
  app.get(
    '/api/menu',
    asyncHandler(async (req, res) => {
      const { category, subcategory, search } = req.query
      const menu = await store.getMenu({
        category: typeof category === 'string' ? category : undefined,
        subcategory: typeof subcategory === 'string' ? subcategory : undefined,
        search: typeof search === 'string' ? search : undefined,
      })
      res.json(menu)
    }),
  )

  app.get(
    '/api/menu/:id',
    asyncHandler(async (req, res) => {
      const menuItemId = parseMenuItemId(req.params.id)
      const item = await store.getMenuItemById(menuItemId)
      res.json({ item })
    }),
  )

  // Customer session management
  app.post(
    '/api/sessions',
    asyncHandler(async (req, res) => {
      const rawSessionId = req.body?.sessionId
      const sessionId = rawSessionId && isValidUuid(rawSessionId) ? rawSessionId.trim() : undefined
      const customerName =
        req.body && Object.hasOwn(req.body, 'customerName')
          ? normalizeCustomerName(req.body.customerName)
          : undefined
      const orderType =
        req.body && Object.hasOwn(req.body, 'orderType')
          ? validateOrderType(req.body.orderType)
          : 'Dine-in'

      const session = await store.createOrUpdateSession({
        sessionId,
        customerName,
        orderType,
      })
      res.status(201).json({ session })
    }),
  )

  app.get(
    '/api/sessions/:sessionId',
    asyncHandler(async (req, res) => {
      const sessionId = requireUuid(req.params.sessionId, 'sessionId')
      const session = await store.getSession(sessionId)
      res.json({ session })
    }),
  )

  app.patch(
    '/api/sessions/:sessionId',
    asyncHandler(async (req, res) => {
      const sessionId = requireUuid(req.params.sessionId, 'sessionId')
      const customerName =
        req.body && Object.hasOwn(req.body, 'customerName')
          ? normalizeCustomerName(req.body.customerName)
          : undefined
      const orderType =
        req.body && Object.hasOwn(req.body, 'orderType')
          ? validateOrderType(req.body.orderType)
          : undefined

      const session = await store.updateSession(sessionId, { customerName, orderType })
      res.json({ session })
    }),
  )

  // Cart management
  app.get(
    '/api/cart',
    asyncHandler(async (req, res) => {
      const sessionId = getSessionIdFromRequest(req)
      const cart = await store.getCart(sessionId)
      res.json({ cart })
    }),
  )

  app.post(
    '/api/cart/items',
    asyncHandler(async (req, res) => {
      const sessionId = getSessionIdFromRequest(req)
      const menuItemId = parseMenuItemId(req.body?.menuItemId)
      const quantity =
        req.body?.quantity !== undefined ? validateQuantity(req.body.quantity) : 1
      const customization = {
        selectedOptions: req.body?.selectedOptions,
        specialInstructions: req.body?.specialInstructions,
      }
      const cart = await store.addCartItem(sessionId, menuItemId, quantity, customization)
      res.status(201).json({ cart })
    }),
  )

  app.patch(
    '/api/cart/items/:menuItemId',
    asyncHandler(async (req, res) => {
      const sessionId = getSessionIdFromRequest(req)
      const menuItemId = parseMenuItemId(req.params.menuItemId)
      const quantity = validateQuantity(req.body?.quantity, { allowZero: true })
      const configKey = typeof req.body?.configKey === 'string' ? req.body.configKey : 'default'
      const cart = await store.setCartItemQuantity(sessionId, menuItemId, quantity, configKey)
      res.json({ cart })
    }),
  )

  app.delete(
    '/api/cart/items/:menuItemId',
    asyncHandler(async (req, res) => {
      const sessionId = getSessionIdFromRequest(req)
      const menuItemId = parseMenuItemId(req.params.menuItemId)
      const configKey = typeof req.query?.configKey === 'string' ? req.query.configKey : 'default'
      const cart = await store.removeCartItem(sessionId, menuItemId, configKey)
      res.json({ cart })
    }),
  )

  app.patch(
    '/api/cart/line-items/:cartItemId',
    asyncHandler(async (req, res) => {
      const sessionId = getSessionIdFromRequest(req)
      const cartItemId = parseCartItemId(req.params.cartItemId)
      const quantity = validateQuantity(req.body?.quantity, { allowZero: true })
      const cart = await store.setCartLineItemQuantity(sessionId, cartItemId, quantity)
      res.json({ cart })
    }),
  )

  app.put(
    '/api/cart/line-items/:cartItemId',
    asyncHandler(async (req, res) => {
      const sessionId = getSessionIdFromRequest(req)
      const cartItemId = parseCartItemId(req.params.cartItemId)
      const quantity =
        req.body?.quantity !== undefined
          ? validateQuantity(req.body.quantity, { allowZero: true })
          : undefined
      const cart = await store.updateCartLineItem(sessionId, cartItemId, {
        quantity,
        selectedOptions: req.body?.selectedOptions,
        specialInstructions: req.body?.specialInstructions,
      })
      res.json({ cart })
    }),
  )

  app.delete(
    '/api/cart/line-items/:cartItemId',
    asyncHandler(async (req, res) => {
      const sessionId = getSessionIdFromRequest(req)
      const cartItemId = parseCartItemId(req.params.cartItemId)
      const cart = await store.removeCartLineItem(sessionId, cartItemId)
      res.json({ cart })
    }),
  )

  app.delete(
    '/api/cart',
    asyncHandler(async (req, res) => {
      const sessionId = getSessionIdFromRequest(req)
      const cart = await store.clearCart(sessionId)
      res.json({ cart })
    }),
  )

  app.post(
    '/api/cart/promo',
    asyncHandler(async (req, res) => {
      const sessionId = getSessionIdFromRequest(req)
      const cart = await store.setCartPromo(sessionId, req.body?.promoCode)
      res.json({ cart })
    }),
  )

  app.delete(
    '/api/cart/promo',
    asyncHandler(async (req, res) => {
      const sessionId = getSessionIdFromRequest(req)
      const cart = await store.clearCartPromo(sessionId)
      res.json({ cart })
    }),
  )

  // Order placement & status tracking
  app.post(
    '/api/orders',
    asyncHandler(async (req, res) => {
      const sessionId = getSessionIdFromRequest(req)
      const customerName =
        req.body && Object.hasOwn(req.body, 'customerName')
          ? normalizeCustomerName(req.body.customerName)
          : undefined
      const orderType =
        req.body && Object.hasOwn(req.body, 'orderType')
          ? validateOrderType(req.body.orderType)
          : undefined

      const order = await store.placeOrder({
        sessionId,
        customerName,
        orderType,
      })
      res.status(201).json({ order })
    }),
  )

  app.get(
    '/api/orders',
    asyncHandler(async (req, res) => {
      const sessionId = getSessionIdFromRequest(req)
      const orders = await store.getOrdersBySession(sessionId)
      res.json({ orders })
    }),
  )

  app.get(
    '/api/orders/:orderId',
    asyncHandler(async (req, res) => {
      const orderId = requireUuid(req.params.orderId, 'orderId')
      const order = await store.getOrderById(orderId)
      const requestedSessionId = req.get('x-session-id') || req.query.sessionId
      if (requestedSessionId) {
        const sessionId = requireUuid(requestedSessionId, 'sessionId')
        if (order.sessionId !== sessionId) {
          throw new HttpError(403, 'FORBIDDEN', 'Order does not belong to this customer session.')
        }
      }
      res.json({ order })
    }),
  )

  app.patch(
    '/api/orders/:orderId/status',
    asyncHandler(async (req, res) => {
      const orderId = requireUuid(req.params.orderId, 'orderId')
      const status = validateOrderStatus(req.body?.status)
      const order = await store.updateOrderStatus(orderId, status)
      res.json({ order })
    }),
  )

  app.patch(
    '/api/orders/:orderId/kitchen',
    asyncHandler(async (req, res) => {
      const orderId = requireUuid(req.params.orderId, 'orderId')
      const order = await store.updateOrderKitchen(orderId, {
        action: typeof req.body?.action === 'string' ? req.body.action : '',
        itemId: req.body?.itemId,
      })
      res.json({ order })
    }),
  )

  app.post(
    '/api/orders/:orderId/cancel',
    asyncHandler(async (req, res) => {
      const orderId = requireUuid(req.params.orderId, 'orderId')
      const requestedSessionId = req.get('x-session-id') || req.query.sessionId || req.body?.sessionId
      if (requestedSessionId) {
        const sessionId = requireUuid(requestedSessionId, 'sessionId')
        const existing = await store.getOrderById(orderId)
        if (existing.sessionId !== sessionId) {
          throw new HttpError(403, 'FORBIDDEN', 'Order does not belong to this customer session.')
        }
      }
      const result = await store.cancelOrder(orderId)
      res.json(result)
    }),
  )

  // Unknown API routes return JSON 404
  app.use('/api', (_req, res) => {
    res.status(404).json({
      error: {
        code: 'ROUTE_NOT_FOUND',
        message: 'API endpoint not found.',
      },
    })
  })

  // Serve built Vite SPA in production when dist/ exists
  if (fs.existsSync(path.join(distDir, 'index.html'))) {
    app.use(express.static(distDir))
    app.get('/{*splat}', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'))
    })
  }

  // Centralized error handler
  app.use((err, _req, res, _next) => {
    if (err instanceof HttpError) {
      res.status(err.status).json({
        error: {
          code: err.code,
          message: err.message,
        },
      })
      return
    }

    if (err?.type === 'entity.parse.failed') {
      res.status(400).json({
        error: {
          code: 'INVALID_JSON',
          message: 'Request body must be valid JSON.',
        },
      })
      return
    }

    console.error('[api-error]', err)
    res.status(500).json({
      error: {
        code: 'INTERNAL_ERROR',
        message: 'An unexpected server error occurred.',
      },
    })
  })

  return app
}
