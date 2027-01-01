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
export const ALLOWED_ITEM_STATUSES = ['queued', 'preparing', 'ready', 'cancelled']
export const TAX_RATE = 0.05

export function computeEstimatedPrepMinutes(items = [], kitchenDelay = false) {
  const activeCount = (items || [])
    .filter((i) => i.itemStatus !== 'cancelled')
    .reduce((sum, i) => sum + Number(i.quantity || 1), 0)
  const base = Math.min(24, Math.max(12, 10 + activeCount * 2))
  return kitchenDelay ? base + 6 : base
}

/**
 * Evaluates full vs partial cancellation cleanly from current order item statuses.
 * Returns null if all active items are already preparing/ready (handled by Scenario C).
 */
export function evaluatePartialOrFullCancellation(order, now = new Date().toISOString()) {
  const items = Array.isArray(order?.items) ? order.items : []
  const activeItems = items.filter((i) => i.itemStatus !== 'cancelled')
  const queuedItems = activeItems.filter((i) => (i.itemStatus || 'queued') === 'queued')
  const preparingItems = activeItems.filter(
    (i) => i.itemStatus === 'preparing' || i.itemStatus === 'ready',
  )

  const previousSubtotal = roundMoney(order.subtotal)
  const previousDiscount = roundMoney(order.discountAmount || 0)
  const previousTax = roundMoney(order.taxAmount || 0)
  const previousTotal = roundMoney(order.totalAmount)

  if (queuedItems.length > 0 && preparingItems.length === 0) {
    return {
      outcome: 'full',
      cancelledItemIds: queuedItems.map((i) => i.id),
      orderPatch: {
        status: 'cancelled',
        cancelledAt: now,
        cancellationOutcome: 'full',
        refundAmount: roundMoney((order.refundAmount || 0) + previousTotal),
        updatedAt: now,
      },
      refundCalculation: {
        status: 'calculated',
        note: 'Calculated refund amount based on order breakdown (settle directly with restaurant staff / original payment method).',
        originalTotal: previousTotal,
        cancelledSubtotal: previousSubtotal,
        discountAdjustment: previousDiscount,
        taxRefunded: previousTax,
        refundTotal: previousTotal,
        updatedTotal: 0,
      },
    }
  }

  if (queuedItems.length > 0 && preparingItems.length > 0) {
    const remainingSubtotal = roundMoney(
      preparingItems.reduce((sum, item) => sum + Number(item.lineTotal || 0), 0),
    )
    const remainingCount = preparingItems.reduce((sum, item) => sum + Number(item.quantity || 1), 0)
    const nextPricing = calculateOrderPricing(remainingSubtotal, order.promoCode || null)
    const refundDelta = roundMoney(Math.max(0, previousTotal - nextPricing.totalAmount))

    return {
      outcome: 'partial',
      cancelledItemIds: queuedItems.map((i) => i.id),
      orderPatch: {
        status: 'preparing',
        itemCount: remainingCount,
        subtotal: nextPricing.subtotal,
        discountAmount: nextPricing.discountAmount,
        taxableSubtotal: nextPricing.taxableSubtotal,
        taxAmount: nextPricing.taxAmount,
        totalAmount: nextPricing.totalAmount,
        estimatedPrepMinutes: computeEstimatedPrepMinutes(preparingItems, Boolean(order.kitchenDelay)),
        cancellationOutcome: 'partial',
        refundAmount: roundMoney((order.refundAmount || 0) + refundDelta),
        preparingAt: order.preparingAt || now,
        updatedAt: now,
      },
      refundCalculation: {
        status: 'calculated',
        note: 'Calculated refund for cancelled items after recalculating promo discount and 5% GST on remaining items (settle with restaurant staff / original payment method).',
        originalTotal: previousTotal,
        cancelledSubtotal: roundMoney(
          queuedItems.reduce((sum, item) => sum + Number(item.lineTotal || 0), 0),
        ),
        discountAdjustment: roundMoney(Math.max(0, previousDiscount - nextPricing.discountAmount)),
        taxRefunded: roundMoney(Math.max(0, previousTax - nextPricing.taxAmount)),
        refundTotal: refundDelta,
        updatedTotal: nextPricing.totalAmount,
      },
    }
  }

  return null
}
export const PROMO_CODES = {
  HARVEST15: {
    code: 'HARVEST15',
    label: 'Seasonal Special (15% off)',
    discountRate: 0.15,
  },
  FORAGE10: {
    code: 'FORAGE10',
    label: 'Table Welcome (10% off)',
    discountRate: 0.1,
  },
}

function roundMoney(amount) {
  return Number(Number(amount || 0).toFixed(2))
}

export function normalizePromoCode(rawPromoCode) {
  if (rawPromoCode === undefined || rawPromoCode === null) return null
  if (typeof rawPromoCode !== 'string') {
    throw new HttpError(400, 'INVALID_PROMO_CODE', 'promoCode must be a string.')
  }
  const code = rawPromoCode.trim().toUpperCase()
  if (!code) {
    throw new HttpError(400, 'INVALID_PROMO_CODE', 'Please enter a promo code.')
  }
  if (!Object.hasOwn(PROMO_CODES, code)) {
    throw new HttpError(
      400,
      'INVALID_PROMO_CODE',
      `Promo code "${code}" is not valid. Try HARVEST15 or FORAGE10.`,
    )
  }
  return code
}

export function calculateOrderPricing(subtotal, rawPromoCode = null) {
  const cleanSubtotal = roundMoney(Math.max(0, Number(subtotal || 0)))
  const promoKey =
    typeof rawPromoCode === 'string' && Object.hasOwn(PROMO_CODES, rawPromoCode.trim().toUpperCase())
      ? rawPromoCode.trim().toUpperCase()
      : null
  const promo = promoKey ? PROMO_CODES[promoKey] : null
  const discountRate = promo ? promo.discountRate : 0
  const discountAmount = cleanSubtotal > 0 ? roundMoney(cleanSubtotal * discountRate) : 0
  const taxableSubtotal = roundMoney(Math.max(0, cleanSubtotal - discountAmount))
  const taxAmount = taxableSubtotal > 0 ? roundMoney(taxableSubtotal * TAX_RATE) : 0
  const totalAmount = roundMoney(taxableSubtotal + taxAmount)

  return {
    subtotal: cleanSubtotal,
    promoCode: promo ? promo.code : null,
    promoLabel: promo ? promo.label : null,
    discountRate,
    discountAmount,
    taxableSubtotal,
    taxRate: TAX_RATE,
    taxAmount,
    totalAmount,
  }
}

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
 * Matches a menu item against a search string across verified dish metadata,
 * ingredients, dietary tags, and allergens (multi-term queries match all terms).
 */
export function matchesMenuSearch(item, searchQuery) {
  const trimmed = typeof searchQuery === 'string' ? searchQuery.trim().toLowerCase() : ''
  if (!trimmed) return true

  const ingredients = Array.isArray(item?.featuredIngredients)
    ? item.featuredIngredients.map((i) => i.name).join(' ')
    : ''
  const dietaryTags = Array.isArray(item?.dietaryTags) ? item.dietaryTags.join(' ') : ''
  const allergens = Array.isArray(item?.allergens) ? item.allergens.join(' ') : ''

  const haystack = [
    item?.name,
    item?.description,
    item?.detailedDescription,
    item?.category,
    item?.subcategory,
    item?.spiceLevel,
    item?.chefNote,
    ingredients,
    dietaryTags,
    allergens,
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase()

  const terms = trimmed.split(/\s+/).filter(Boolean)
  return terms.every((term) => haystack.includes(term))
}

export function getGroupLimits(group) {
  const optionsCount = Array.isArray(group?.options) ? group.options.length : 0
  const isSingle = group?.type === 'single'
  const minSelect =
    typeof group?.minSelect === 'number' ? group.minSelect : group?.required ? 1 : 0
  const maxSelect =
    typeof group?.maxSelect === 'number'
      ? group.maxSelect
      : isSingle
        ? 1
        : Math.max(optionsCount, 1)
  return { minSelect, maxSelect }
}

/**
 * Validates and canonicalizes selected customization options against the dish definition,
 * enforcing required groups and min/max selection limits while computing modifier prices
 * exclusively from server-defined menu option metadata.
 * When `applyDefaultsForRequired` is true (quick ADD from menu cards), groups with
 * `minSelect > 0` without explicit selection default to their first `minSelect` options.
 */
export function resolveCartCustomization(
  dish,
  rawSelectedOptions,
  rawSpecialInstructions,
  { applyDefaultsForRequired = true } = {},
) {
  const groups = Array.isArray(dish?.customizationGroups) ? dish.customizationGroups : []
  const specialInstructions = normalizeSpecialInstructions(rawSpecialInstructions)

  if (
    rawSelectedOptions !== undefined &&
    rawSelectedOptions !== null &&
    !Array.isArray(rawSelectedOptions)
  ) {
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
      throw new HttpError(
        400,
        'INVALID_OPTIONS',
        `Unknown customization group: ${groupId || '(empty)'}.`,
      )
    }
    const option = (group.options || []).find((o) => o.id === optionId)
    if (!option) {
      throw new HttpError(
        400,
        'INVALID_OPTIONS',
        `Unknown option ${optionId || '(empty)'} for ${group.title}.`,
      )
    }
    if (!selectedByGroup.has(groupId)) selectedByGroup.set(groupId, new Map())
    const picked = selectedByGroup.get(groupId)
    const { maxSelect } = getGroupLimits(group)
    if (group.type === 'single' && picked.size > 0 && !picked.has(optionId)) {
      throw new HttpError(400, 'INVALID_OPTIONS', `Only one choice is allowed for ${group.title}.`)
    }
    if (!picked.has(optionId) && picked.size >= maxSelect) {
      throw new HttpError(
        400,
        'MAX_SELECTION_EXCEEDED',
        `You can select at most ${maxSelect} option${maxSelect === 1 ? '' : 's'} for ${group.title}.`,
      )
    }
    picked.set(optionId, option)
  }

  const canonicalOptions = []
  let optionsPriceDelta = 0

  for (const group of groups) {
    const picked = selectedByGroup.get(group.id)
    const pickedCount = picked ? picked.size : 0
    const { minSelect, maxSelect } = getGroupLimits(group)

    if (pickedCount === 0 && (group.required || minSelect > 0)) {
      if (applyDefaultsForRequired && Array.isArray(group.options) && group.options.length > 0) {
        const takeCount = Math.min(Math.max(minSelect, 1), group.options.length)
        for (let i = 0; i < takeCount; i++) {
          const defaultOpt = group.options[i]
          const delta = Number(defaultOpt.priceDelta || 0)
          optionsPriceDelta = Number((optionsPriceDelta + delta).toFixed(2))
          canonicalOptions.push({
            groupId: group.id,
            groupTitle: group.title,
            optionId: defaultOpt.id,
            label: defaultOpt.label,
            priceDelta: delta,
          })
        }
        continue
      }
      throw new HttpError(
        400,
        'MISSING_REQUIRED_OPTION',
        `Please select at least ${Math.max(minSelect, 1)} option for ${group.title}.`,
      )
    }

    if (pickedCount > 0 && pickedCount < minSelect) {
      throw new HttpError(
        400,
        'MIN_SELECTION_NOT_MET',
        `Please select at least ${minSelect} options for ${group.title}.`,
      )
    }

    if (pickedCount > maxSelect) {
      throw new HttpError(
        400,
        'MAX_SELECTION_EXCEEDED',
        `You can select at most ${maxSelect} options for ${group.title}.`,
      )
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
      const { minSelect } = getGroupLimits(grp)
      return (grp?.required || minSelect > 0) && grp.options?.[0]?.id === opt.optionId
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
