export class HttpError extends Error {
  constructor(status, code, message) {
    super(message)
    this.name = 'HttpError'
    this.status = status
    this.code = code
  }
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
export const ALLOWED_ORDER_TYPES = ['Dine-in', 'Takeaway']
export const ALLOWED_ORDER_STATUSES = ['received', 'preparing', 'ready', 'completed', 'cancelled']

export function isValidUuid(value) {
  return typeof value === 'string' && UUID_RE.test(value.trim())
}

export function requireUuid(value, fieldName = 'id') {
  if (!isValidUuid(value)) {
    throw new HttpError(400, 'INVALID_ID', `Valid UUID is required for ${fieldName}.`)
  }
  return value.trim()
}

export function parseMenuItemId(value) {
  const num = Number(value)
  if (!Number.isInteger(num) || num <= 0) {
    throw new HttpError(400, 'INVALID_MENU_ITEM_ID', 'menuItemId must be a positive integer.')
  }
  return num
}

export function parseCartItemId(value) {
  const num = Number(value)
  if (!Number.isInteger(num) || num <= 0) {
    throw new HttpError(400, 'INVALID_CART_ITEM_ID', 'cartItemId must be a positive integer.')
  }
  return num
}

export function normalizeCustomerName(value) {
  if (value === undefined || value === null) return null
  if (typeof value !== 'string') {
    throw new HttpError(400, 'INVALID_CUSTOMER_NAME', 'customerName must be a string.')
  }
  const trimmed = value.trim()
  if (!trimmed) return null
  if (trimmed.length > 80) {
    throw new HttpError(400, 'INVALID_CUSTOMER_NAME', 'customerName must be 80 characters or fewer.')
  }
  return trimmed
}

export function validateOrderType(value, fallback = 'Dine-in') {
  if (value === undefined || value === null || value === '') return fallback
  if (typeof value !== 'string' || !ALLOWED_ORDER_TYPES.includes(value)) {
    throw new HttpError(
      400,
      'INVALID_ORDER_TYPE',
      `orderType must be one of: ${ALLOWED_ORDER_TYPES.join(', ')}.`,
    )
  }
  return value
}

export function validateQuantity(value, { allowZero = false } = {}) {
  const num = Number(value)
  const min = allowZero ? 0 : 1
  if (!Number.isInteger(num) || num < min || num > 99) {
    throw new HttpError(
      400,
      'INVALID_QUANTITY',
      `quantity must be an integer between ${min} and 99.`,
    )
  }
  return num
}

export function validateOrderStatus(value) {
  if (typeof value !== 'string' || !ALLOWED_ORDER_STATUSES.includes(value)) {
    throw new HttpError(
      400,
      'INVALID_STATUS',
      `status must be one of: ${ALLOWED_ORDER_STATUSES.join(', ')}.`,
    )
  }
  return value
}

export function normalizeSpecialInstructions(value) {
  if (value === undefined || value === null) return ''
  if (typeof value !== 'string') {
    throw new HttpError(400, 'INVALID_INSTRUCTIONS', 'specialInstructions must be a string.')
  }
  const trimmed = value.trim()
  if (trimmed.length > 300) {
    throw new HttpError(
      400,
      'INVALID_INSTRUCTIONS',
      'specialInstructions must be 300 characters or fewer.',
    )
  }
  return trimmed
}

/**
 * Validates and canonicalizes selected customization options against the dish definition.
 * When `applyDefaultsForRequired` is true (e.g. quick ADD from the menu card), required
 * single-choice groups without an explicit selection fall back to their first option.
 */
export function resolveCartCustomization(
  dish,
  rawSelectedOptions,
  rawSpecialInstructions,
  { applyDefaultsForRequired = true } = {},
) {
  const groups = Array.isArray(dish?.customizationGroups) ? dish.customizationGroups : []
  const specialInstructions = normalizeSpecialInstructions(rawSpecialInstructions)

  if (rawSelectedOptions !== undefined && rawSelectedOptions !== null && !Array.isArray(rawSelectedOptions)) {
    throw new HttpError(400, 'INVALID_OPTIONS', 'selectedOptions must be an array.')
  }

  const requestedList = Array.isArray(rawSelectedOptions) ? rawSelectedOptions : []
  const groupById = new Map(groups.map((g) => [g.id, g]))
  const selectedByGroup = new Map()

  for (const entry of requestedList) {
    if (!entry || typeof entry !== 'object') {
      throw new HttpError(400, 'INVALID_OPTIONS', 'Each selected option must be an object.')
    }
    const groupId = typeof entry.groupId === 'string' ? entry.groupId.trim() : ''
    const optionId = typeof entry.optionId === 'string' ? entry.optionId.trim() : ''
    const group = groupById.get(groupId)
    if (!group) {
      throw new HttpError(400, 'INVALID_OPTIONS', `Unknown customization group: ${groupId || '(empty)'}.`)
    }
    const option = (group.options || []).find((o) => o.id === optionId)
    if (!option) {
      throw new HttpError(400, 'INVALID_OPTIONS', `Unknown option ${optionId || '(empty)'} for ${group.title}.`)
    }
    if (!selectedByGroup.has(groupId)) selectedByGroup.set(groupId, new Map())
    const picked = selectedByGroup.get(groupId)
    if (group.type === 'single' && picked.size > 0 && !picked.has(optionId)) {
      throw new HttpError(400, 'INVALID_OPTIONS', `Only one choice is allowed for ${group.title}.`)
    }
    picked.set(optionId, option)
  }

  const canonicalOptions = []
  let optionsPriceDelta = 0

  for (const group of groups) {
    const picked = selectedByGroup.get(group.id)
    if ((!picked || picked.size === 0) && group.required) {
      if (applyDefaultsForRequired && Array.isArray(group.options) && group.options.length > 0) {
        const defaultOpt = group.options[0]
        const delta = Number(defaultOpt.priceDelta || 0)
        optionsPriceDelta = Number((optionsPriceDelta + delta).toFixed(2))
        canonicalOptions.push({
          groupId: group.id,
          groupTitle: group.title,
          optionId: defaultOpt.id,
          label: defaultOpt.label,
          priceDelta: delta,
        })
        continue
      }
      throw new HttpError(400, 'MISSING_REQUIRED_OPTION', `Please select an option for ${group.title}.`)
    }
    if (!picked) continue
    for (const option of group.options || []) {
      if (!picked.has(option.id)) continue
      const delta = Number(option.priceDelta || 0)
      optionsPriceDelta = Number((optionsPriceDelta + delta).toFixed(2))
      canonicalOptions.push({
        groupId: group.id,
        groupTitle: group.title,
        optionId: option.id,
        label: option.label,
        priceDelta: delta,
      })
    }
  }

  const isPlainDefault =
    canonicalOptions.every((opt) => {
      const grp = groupById.get(opt.groupId)
      return grp?.required && grp.options?.[0]?.id === opt.optionId
    }) && !specialInstructions

  const configKey = isPlainDefault
    ? 'default'
    : JSON.stringify({
        opts: canonicalOptions.map((o) => `${o.groupId}:${o.optionId}`),
        notes: specialInstructions,
      })

  return {
    configKey,
    selectedOptions: canonicalOptions,
    specialInstructions,
    optionsPriceDelta,
  }
}
