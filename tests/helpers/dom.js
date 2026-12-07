/**
 * Minimal DOM used to run production content-script code in a Node test.
 *
 * The repository intentionally has no browser test environment, so this shim
 * implements only the element APIs the download/media features touch: tree
 * construction, `querySelector(All)` with the selector grammar those features
 * use, class lists, attributes, event listeners, and one microtask-flushed
 * MutationObserver. It is not a general-purpose DOM.
 */

import { vi } from 'vitest'

//#region Selector parsing
const ATTRIBUTE_PATTERN =
  /^\[\s*([\w-]+)\s*(?:([~^$*|]?=)\s*(?:"([^"]*)"|'([^']*)'|([^\]\s]+))\s*(i)?)?\s*\]/

/**
 * Splits a selector list on top-level commas, respecting brackets, quotes and
 * parentheses so `:has(a, b)` stays one compound selector.
 * @param {string} selector
 * @returns {string[]}
 */
function splitTopLevel(selector, separator = ',') {
  const parts = []
  let depth = 0
  let quote = ''
  let current = ''
  for (const char of selector) {
    if (quote) {
      current += char
      if (char === quote) quote = ''
      continue
    }
    if (char === '"' || char === "'") {
      quote = char
      current += char
      continue
    }
    if (char === '(' || char === '[') depth++
    else if (char === ')' || char === ']') depth--
    if (char === separator && depth === 0) {
      parts.push(current.trim())
      current = ''
      continue
    }
    current += char
  }
  if (current.trim()) parts.push(current.trim())
  return parts
}

/**
 * Parses one compound selector (`tag.class[attr="v"]:has(...)`) into tests.
 * @param {string} compound
 * @returns {((element: any) => boolean)[]}
 */
function parseCompound(compound) {
  const tests = []
  let rest = compound.trim()
  if (!rest) return tests

  const tagMatch = /^[a-zA-Z][\w-]*/.exec(rest)
  if (tagMatch) {
    const tag = tagMatch[0].toUpperCase()
    tests.push((element) => element.localName === tag.toLowerCase())
    rest = rest.slice(tagMatch[0].length)
  }

  while (rest.length > 0) {
    if (rest.startsWith('#')) {
      const idMatch = /^#([\w-]+)/.exec(rest)
      if (!idMatch) throw new Error(`Unsupported id selector: ${compound}`)
      tests.push((element) => element.getAttribute('id') === idMatch[1])
      rest = rest.slice(idMatch[0].length)
      continue
    }
    if (rest.startsWith('.')) {
      const classMatch = /^\.([\w-]+)/.exec(rest)
      if (!classMatch) throw new Error(`Unsupported class selector: ${compound}`)
      tests.push((element) => element.classList.contains(classMatch[1]))
      rest = rest.slice(classMatch[0].length)
      continue
    }
    if (rest.startsWith('[')) {
      const attributeMatch = ATTRIBUTE_PATTERN.exec(rest)
      if (!attributeMatch) throw new Error(`Unsupported attribute selector: ${compound}`)
      const [, name, operator, doubleQuoted, singleQuoted, bare, insensitive] = attributeMatch
      const value = doubleQuoted ?? singleQuoted ?? bare ?? ''
      tests.push((element) => {
        const actual = element.getAttribute(name)
        if (actual == null) return false
        const haystack = insensitive ? actual.toLowerCase() : actual
        const needle = insensitive ? value.toLowerCase() : value
        if (!operator) return true
        if (operator === '=') return haystack === needle
        if (operator === '*=') return haystack.includes(needle)
        if (operator === '^=') return haystack.startsWith(needle)
        if (operator === '$=') return haystack.endsWith(needle)
        if (operator === '~=') return haystack.split(/\s+/).includes(needle)
        if (operator === '|=') return haystack === needle || haystack.startsWith(`${needle}-`)
        return false
      })
      rest = rest.slice(attributeMatch[0].length)
      continue
    }
    if (rest.startsWith(':has(')) {
      const close = findClosingParen(rest)
      const inner = rest.slice(5, close)
      const innerComplexes = parseSelector(inner)
      // Relative selector: any descendant matching, with `:scope` = this element
      tests.push((element) =>
        descendants(element).some((child) =>
          innerComplexes.some((complex) => complexMatches(child, complex, element)),
        ),
      )
      rest = rest.slice(close + 1)
      continue
    }
    if (rest.startsWith(':is(')) {
      const close = findClosingParen(rest)
      const inner = rest.slice(4, close)
      const alternatives = splitTopLevel(inner).map(parseCompound)
      tests.push((element) => alternatives.some((chain) => chain.every((test) => test(element))))
      rest = rest.slice(close + 1)
      continue
    }
    if (rest.startsWith(':not(')) {
      const close = findClosingParen(rest)
      const inner = rest.slice(5, close)
      const alternatives = splitTopLevel(inner).map(parseCompound)
      tests.push((element) => !alternatives.some((chain) => chain.every((test) => test(element))))
      rest = rest.slice(close + 1)
      continue
    }
    if (rest === ':scope') {
      tests.push((element) => Boolean(element.__scopeMatch))
      rest = ''
      continue
    }
    throw new Error(`Unsupported selector fragment: ${rest} in ${compound}`)
  }

  return tests
}

/** @param {any} element */
function descendants(element) {
  const found = []
  const visit = (node) => {
    for (const child of node.children) {
      found.push(child)
      visit(child)
    }
  }
  visit(element)
  return found
}

/** @param {string} input */
function findClosingParen(input) {
  let depth = 0
  for (let i = input.indexOf('(') + 1; i < input.length; i++) {
    if (input[i] === '(') depth++
    else if (input[i] === ')') {
      if (depth === 0) return i
      depth--
    }
  }
  throw new Error(`Unclosed pseudo-class: ${input}`)
}

/**
 * Splits a selector into combinator-aware steps, e.g. `a > b c` becomes
 * [{combinator:' ', compound:'a'}, {combinator:'>', compound:'b'}, ...].
 * @param {string} selector
 */
function parseSelector(selector) {
  return splitTopLevel(selector).map((part) => {
    const steps = []
    let combinator = ' '
    let current = ''
    let depth = 0
    let quote = ''
    const flush = () => {
      if (current.trim()) steps.push({ combinator, tests: parseCompound(current.trim()) })
      current = ''
    }
    for (const char of part) {
      if (quote) {
        current += char
        if (char === quote) quote = ''
        continue
      }
      if (char === '"' || char === "'") {
        quote = char
        current += char
        continue
      }
      if (char === '(' || char === '[') depth++
      else if (char === ')' || char === ']') depth--
      if (depth === 0 && (char === '>' || char === '+' || char === '~')) {
        flush()
        combinator = char
        continue
      }
      if (depth === 0 && /\s/.test(char)) {
        flush()
        continue
      }
      current += char
    }
    flush()
    return steps
  })
}

/**
 * Matches a parsed complex selector against an element, honouring ancestor and
 * sibling combinators. `:scope` resolves to `scopeRoot`, matching the DOM for
 * the relative descendant selectors the content script uses.
 * @param {any} element
 * @param {{combinator: string, tests: ((element: any) => boolean)[]}[]} complex
 * @param {any} [scopeRoot]
 * @returns {boolean}
 */
function complexMatches(element, complex, scopeRoot) {
  function matchFrom(node, index) {
    if (!node) return false
    const scoped = node === scopeRoot
    if (scoped) node.__scopeMatch = true
    const matched = complex[index].tests.every((test) => test(node))
    if (scoped) delete node.__scopeMatch
    if (!matched) return false
    if (index === 0) return true
    const relation = complex[index].combinator
    if (relation === '>') return matchFrom(node.parentElement, index - 1)
    if (relation === '+' || relation === '~') {
      const siblings = node.parentElement?.children ?? []
      const position = siblings.indexOf(node)
      if (relation === '+')
        return position > 0 ? matchFrom(siblings[position - 1], index - 1) : false
      for (let i = position - 1; i >= 0; i--) if (matchFrom(siblings[i], index - 1)) return true
      return false
    }
    for (let parent = node.parentElement; parent; parent = parent.parentElement) {
      if (matchFrom(parent, index - 1)) return true
    }
    return false
  }
  return matchFrom(element, complex.length - 1)
}
//#endregion

//#region Element
let nextUid = 1

class ShimClassList {
  /** @param {ShimElement} element */
  constructor(element) {
    /** @type {ShimElement} */
    this.element = element
  }

  /** @param {...string} tokens */
  add(...tokens) {
    const next = new Set(this.element.getAttribute('class')?.split(/\s+/).filter(Boolean) ?? [])
    for (const token of tokens) next.add(token)
    this.element.setAttribute('class', [...next].join(' '))
  }

  /** @param {...string} tokens */
  remove(...tokens) {
    const next = new Set(this.element.getAttribute('class')?.split(/\s+/).filter(Boolean) ?? [])
    for (const token of tokens) next.delete(token)
    this.element.setAttribute('class', [...next].join(' '))
  }

  /** @param {string} token */
  contains(token) {
    return (this.element.getAttribute('class')?.split(/\s+/).filter(Boolean) ?? []).includes(token)
  }

  /** @param {string} token @param {boolean} [force] */
  toggle(token, force) {
    const has = this.contains(token)
    const shouldAdd = force === undefined ? !has : force
    if (shouldAdd && !has) this.add(token)
    else if (!shouldAdd && has) this.remove(token)
    return shouldAdd
  }
}

class ShimElement {
  /** @param {string} tagName */
  constructor(tagName = 'div') {
    this.localName = tagName.toLowerCase()
    this.uid = nextUid++
    /** @type {Record<string, string>} */
    this.attributes = {}
    this.childNodes = []
    /** @type {ShimElement[]} */
    this.children = []
    /** @type {ShimElement | null} */
    this.parentElement = null
    this.classList = new ShimClassList(this)
    /** @type {{type: string, listener: Function, capture?: boolean}[]} */
    this.listeners = []
    this.textContent = ''
    this.disabled = false
    this.dataset = {}
    this.style = {
      /** @type {Record<string, string>} */
      values: {},
      /** @param {string} name @param {string} value */
      setProperty(name, value) {
        this.values[name] = value
      },
      /** @param {string} name */
      removeProperty(name) {
        delete this.values[name]
      },
    }
    this.isConnected = true
    this.offsetHeight = 0
    /** @type {any} */
    this.ownerDocument = null
  }

  /**
   * Set by the observer registry once the document exists. Elements notify it
   * of tree changes so MutationObservers behave like the real API.
   * @type {((records: any[]) => void) | null}
   */
  static onMutate = null

  /** Upper-case element name, as the DOM exposes it */
  get tagName() {
    return this.localName.toUpperCase()
  }

  get nodeName() {
    return this.tagName
  }

  /** Needed by assertion libraries that pretty-print a diff of elements */
  getAttributeNames() {
    return Object.keys(this.attributes)
  }

  /** @param {string} name */
  getAttribute(name) {
    return Object.hasOwn(this.attributes, name) ? this.attributes[name] : null
  }

  /** @param {string} name */
  hasAttribute(name) {
    return Object.hasOwn(this.attributes, name)
  }

  /** @param {string} name @param {string | null | undefined} value */
  setAttribute(name, value) {
    this.attributes[name] = String(value)
  }

  /** @param {string} name */
  removeAttribute(name) {
    delete this.attributes[name]
  }

  // Reflected properties the content script reads directly
  get src() {
    return this.getAttribute('src') ?? ''
  }

  set src(value) {
    this.setAttribute('src', value)
  }

  get href() {
    const value = this.getAttribute('href') ?? ''
    if (!value || /^[a-z]+:/i.test(value)) return value
    return `https://x.com${value}`
  }

  set href(value) {
    this.setAttribute('href', value)
  }

  get id() {
    return this.getAttribute('id') ?? ''
  }

  set id(value) {
    this.setAttribute('id', value)
  }

  get currentSrc() {
    return this.getAttribute('src') ?? ''
  }

  get tabIndex() {
    return Number(this.getAttribute('tabindex') ?? -1)
  }

  set tabIndex(value) {
    this.setAttribute('tabindex', String(value))
  }

  get className() {
    return this.getAttribute('class') ?? ''
  }

  set className(value) {
    this.setAttribute('class', value)
  }

  get firstChild() {
    return this.childNodes[0] ?? null
  }

  get firstElementChild() {
    return this.children[0] ?? null
  }

  get nextElementSibling() {
    const siblings = this.parentElement?.children ?? []
    const index = siblings.indexOf(this)
    return index === -1 ? null : (siblings[index + 1] ?? null)
  }

  get parentNode() {
    return this.parentElement
  }

  get matches() {
    return (selector) =>
      parseSelector(selector).some((complex) => complexMatches(this, complex, this))
  }

  /** @param {ShimElement} child @param {ShimElement | null} [before] */
  insertBefore(child, before) {
    const existing = this.children.indexOf(child)
    if (existing !== -1) this.children.splice(existing, 1)
    const index = before ? this.children.indexOf(before) : -1
    if (index === -1) this.children.push(child)
    else this.children.splice(index, 0, child)
    child.parentElement = this
    if (this.ownerDocument) stampOwnerDocument(child, this.ownerDocument)
    this.childNodes = [...this.children]
    ShimElement.onMutate?.([{ type: 'childList', target: this, addedNodes: [child] }])
    return child
  }

  /** @param {ShimElement} child */
  removeChild(child) {
    child.remove()
    return child
  }

  /** @param {ShimElement} child */
  appendChild(child) {
    return this.insertBefore(child, null)
  }

  /** @param {ShimElement} child */
  append(child) {
    this.appendChild(child)
  }

  /** @param {string} position @param {ShimElement} node */
  insertAdjacentElement(position, node) {
    if (position === 'beforebegin' && this.parentElement)
      this.parentElement.insertBefore(node, this)
    else if (position === 'beforeend') this.appendChild(node)
    else throw new Error(`Unsupported insertAdjacentElement position: ${position}`)
    return node
  }

  /** @param {string} _html */
  insertAdjacentHTML(_position, _html) {
    // Only used for non-download decoration; ignored by the shim
  }

  remove() {
    if (!this.parentElement) return
    const siblings = this.parentElement.children
    const index = siblings.indexOf(this)
    if (index !== -1) siblings.splice(index, 1)
    this.parentElement.childNodes = [...siblings]
    ShimElement.onMutate?.([{ type: 'childList', target: this.parentElement, addedNodes: [] }])
    this.parentElement = null
    this.isConnected = false
  }

  /**
   * Documents the relative order of two nodes the way the real API does, which
   * the media collector uses to restore X's media order.
   * @param {ShimElement} other
   */
  compareDocumentPosition(other) {
    if (other === this) return 0
    const order = []
    /** @param {ShimElement} el */
    const visit = (el) => {
      order.push(el)
      for (const child of el.children) visit(child)
    }
    /** @param {ShimElement} el */
    const rootOf = (el) => {
      let node = el
      while (node.parentElement) node = node.parentElement
      return node
    }
    visit(rootOf(this))
    const mine = order.indexOf(this)
    const theirs = order.indexOf(other)
    if (theirs === -1) return 1 // other is in a different tree
    // Bit values match the DOM spec constants
    return theirs > mine ? 4 : 2
  }

  /** Detaches like removal but keeps the shim connectable again on insert */
  getBoundingClientRect() {
    return { left: 0, top: 0, width: 0, height: 0, right: 0, bottom: 0 }
  }

  getClientRects() {
    return [this.getBoundingClientRect()]
  }

  /** @param {string} type @param {Function} listener @param {boolean | object} [options] */
  addEventListener(type, listener, options) {
    this.listeners.push({ type, listener, capture: Boolean(options) })
  }

  /** @param {string} type @param {Function} listener */
  removeEventListener(type, listener) {
    this.listeners = this.listeners.filter(
      (entry) => entry.type !== type || entry.listener !== listener,
    )
  }

  /** @param {{type: string, detail?: any}} event */
  dispatchEvent(event) {
    const type = event?.type
    const detail = event?.detail
    const dispatched = { type, target: this, detail, defaultPrevented: false }
    for (const entry of [...this.listeners]) {
      if (entry.type !== type) continue
      entry.listener.call(this, {
        ...dispatched,
        preventDefault() {
          dispatched.defaultPrevented = true
        },
        stopPropagation() {},
        stopImmediatePropagation() {},
      })
    }
    return !dispatched.defaultPrevented
  }

  /** @param {string} selector */
  querySelectorAll(selector) {
    const complexes = parseSelector(selector)
    /** @type {ShimElement[]} */
    const found = []
    const visit = (node) => {
      for (const child of node.children) {
        if (complexes.some((complex) => complexMatches(child, complex, this))) found.push(child)
        visit(child)
      }
    }
    visit(this)
    return found
  }

  /** @param {string} selector */
  querySelector(selector) {
    return this.querySelectorAll(selector)[0] ?? null
  }

  /** @param {string} selector */
  closest(selector) {
    const complexes = parseSelector(selector)
    /** @type {any} */
    let node = this
    for (; node; node = node.parentElement) {
      if (complexes.some((complex) => complexMatches(node, complex, this))) return node
    }
    return null
  }

  /** @param {ShimElement} other */
  contains(other) {
    for (let node = other; node; node = node.parentElement) if (node === this) return true
    return false
  }

  get childrenCount() {
    return this.children.length
  }
}
//#endregion

//#region Document
/** @returns {ShimElement} */
export function createElement(tagName) {
  return new ShimElement(tagName)
}

/** @param {ShimElement} root @param {any} document */
function stampOwnerDocument(root, document) {
  root.ownerDocument = document
  for (const child of root.children) stampOwnerDocument(child, document)
}

/**
 * Builds an element tree from a compact description, e.g.
 * createTree(['div', {class: 'a'}, [['span', {id: 'x'}]]]).
 * @param {[string, Record<string, any>?, any[]?]} description
 * @returns {ShimElement}
 */
export function createTree([tagName, attributes = {}, children = []]) {
  const element = new ShimElement(tagName)
  for (const [name, value] of Object.entries(attributes)) {
    if (name === 'class') element.setAttribute('class', value)
    else if (name === 'text') element.textContent = value
    else if (name === 'dataset') Object.assign(element.dataset, value)
    else element.setAttribute(name, value)
  }
  for (const child of children) {
    element.appendChild(child instanceof ShimElement ? child : createTree(child))
  }
  return /** @type {any} */ (element)
}

/**
 * Creates a document stub whose listeners are shared with the shim elements, so
 * production code can register document-level bridges.
 */
export function createDocument() {
  const documentElement = new ShimElement('html')
  const body = new ShimElement('body')
  const head = new ShimElement('head')
  documentElement.appendChild(head)
  documentElement.appendChild(body)
  const document = {
    documentElement,
    body,
    head,
    baseURI: 'https://x.com/home',
    listeners: [],
    /** @param {string} type @param {Function} listener */
    addEventListener(type, listener) {
      this.listeners.push({ type, listener })
    },
    /** @param {string} type @param {Function} listener */
    removeEventListener(type, listener) {
      this.listeners = this.listeners.filter(
        (entry) => entry.type !== type || entry.listener !== listener,
      )
    },
    /** @param {{type: string, detail?: any}} event */
    dispatchEvent(event) {
      for (const entry of [...this.listeners]) {
        if (entry.type !== event.type) continue
        entry.listener({ type: event.type, detail: event.detail, target: document })
      }
    },
    /** @param {string} selector */
    querySelector(selector) {
      return documentElement.querySelector(selector)
    },
    /** @param {string} selector */
    querySelectorAll(selector) {
      return documentElement.querySelectorAll(selector)
    },
    /** @param {string} tagName */
    createElement(tagName) {
      const element = new ShimElement(tagName)
      element.ownerDocument = document
      return element
    },
    /** @param {string} _namespace @param {string} tagName */
    createElementNS(_namespace, tagName) {
      const element = new ShimElement(tagName)
      element.ownerDocument = document
      return element
    },
    title: '',
    activeElement: null,
  }
  documentElement.ownerDocument = document
  stampOwnerDocument(documentElement, document)
  return document
}

/**
 * Installs shim globals required by the content script and by the download
 * bridge. Returns a teardown-friendly record of what was registered.
 * @param {{downloadResponse?: any, sendMessageError?: string}} [options]
 */
export function installContentGlobals(options = {}) {
  const document = createDocument()
  const windowListeners = []
  const globalListeners = []
  const sentMessages = []

  const windowStub = {
    location: {
      origin: 'https://x.com',
      href: 'https://x.com/home',
      pathname: '/home',
      search: '',
      hash: '',
      protocol: 'https:',
      replace() {},
    },
    document,
    devicePixelRatio: 1,
    /** @param {string} type @param {Function} listener */
    addEventListener(type, listener) {
      windowListeners.push({ type, listener })
    },
    /** @param {string} type @param {Function} listener */
    removeEventListener(type, listener) {
      const index = windowListeners.findIndex(
        (entry) => entry.type === type && entry.listener === listener,
      )
      if (index !== -1) windowListeners.splice(index, 1)
    },
    matchMedia: (query) => ({
      matches: false,
      media: query,
      addEventListener() {},
      removeEventListener() {},
      addListener() {},
      removeListener() {},
    }),
    /** @param {any} message */
    postMessage(message) {
      windowStub.dispatchEvent({ type: 'message', data: message })
    },
    /** @param {{type: string, data?: any, detail?: any}} event */
    dispatchEvent(event) {
      for (const entry of [...windowListeners]) {
        if (entry.type !== event.type) continue
        entry.listener({
          type: event.type,
          data: event.data,
          detail: event.detail,
          source: windowStub,
        })
      }
    },
  }

  const documentListeners = document.listeners

  vi.stubGlobal('window', windowStub)
  vi.stubGlobal('document', document)
  vi.stubGlobal('location', windowStub.location)
  vi.stubGlobal('navigator', { userAgent: 'Mozilla/5.0 Chrome/120' })
  // The media collector reads one position bit, and assertions use `instanceof`.
  // A real element class would need a full prototype chain, so the constructor
  // is kept callable only for the `instanceof` brand check.
  const NodeStub = /** @type {any} */ (function Node() {})
  NodeStub.DOCUMENT_POSITION_FOLLOWING = 4
  vi.stubGlobal('Node', NodeStub)
  // Brand checks in the media code only need a working `instanceof`
  vi.stubGlobal('HTMLElement', ShimElement)
  // High-resolution image swaps never fire load events here; the code paths
  // that use them only need the element to exist
  vi.stubGlobal(
    'Image',
    class Image {
      constructor() {
        this.decoding = ''
        this.src = ''
        this.onload = null
      }
      /** @param {string} url */
      set src(url) {
        this._src = url
      }
      get src() {
        return this._src || ''
      }
    },
  )
  vi.stubGlobal('localStorage', createStorage())
  vi.stubGlobal(
    'CustomEvent',
    class CustomEvent {
      constructor(type, init = {}) {
        this.type = type
        this.detail = init.detail
      }
    },
  )
  vi.stubGlobal(
    'ResizeObserver',
    class ResizeObserver {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  )
  vi.stubGlobal(
    'IntersectionObserver',
    class IntersectionObserver {
      observe() {}
      unobserve() {}
      disconnect() {}
      takeRecords() {
        return []
      }
    },
  )
  // One microtask-flushed registry shared by every observer, mirroring how a
  // real MutationObserver batches mutations from the same synchronous turn.
  let pendingRecords = []
  let flushScheduled = false
  const activeObservers = new Set()

  function scheduleFlush() {
    if (flushScheduled) return
    flushScheduled = true
    void Promise.resolve().then(() => {
      flushScheduled = false
      const records = pendingRecords
      pendingRecords = []
      for (const observer of [...activeObservers]) {
        const relevant = records.filter((record) =>
          observer.observations.some(
            (observation) =>
              observation.target === record.target ||
              (observation.options.subtree && observation.target.contains(record.target)),
          ),
        )
        if (relevant.length === 0) continue
        observer.callback(relevant, observer)
      }
    })
  }

  /** @param {{type: string, target: ShimElement, addedNodes?: ShimElement[]}[]} records */
  function notifyMutations(records) {
    for (const record of records) pendingRecords.push(record)
    scheduleFlush()
  }

  vi.stubGlobal(
    'MutationObserver',
    class MutationObserver {
      constructor(callback) {
        this.callback = callback
        this.observations = []
        activeObservers.add(this)
      }
      /** @param {ShimElement} target @param {{childList?: boolean, subtree?: boolean, attributes?: boolean}} [options] */
      observe(target, options = {}) {
        this.observations.push({ target, options: { childList: true, ...options } })
      }
      disconnect() {
        this.observations = []
        activeObservers.delete(this)
      }
      takeRecords() {
        return []
      }
    },
  )

  // Declared before use by the element tree, which mutates during construction
  ShimElement.onMutate = (records) => notifyMutations(records)

  const storage = {}
  const chromeStub = {
    runtime: {
      getManifest: () => ({ version: '5.0.0', host_permissions: [], manifest_version: 3 }),
      getURL: (path) => `chrome-extension://cpft/${path}`,
      lastError: options.sendMessageError ? { message: options.sendMessageError } : undefined,
      onMessage: { addListener: (listener) => globalListeners.push(listener) },
      sendMessage: (message, callback) => {
        sentMessages.push(message)
        if (callback) callback(options.downloadResponse)
      },
    },
    storage: {
      local: {
        get: (keys, callback) => {
          if (typeof callback !== 'function') {
            // Promise form used by the shared settings helpers
            const promised = {}
            const keyList =
              typeof keys === 'string'
                ? [keys]
                : Array.isArray(keys)
                  ? keys
                  : Object.keys(keys ?? {})
            for (const key of keyList) {
              if (Object.hasOwn(storage, key)) promised[key] = storage[key]
              else if (keys && typeof keys === 'object' && !Array.isArray(keys))
                promised[key] = keys[key]
            }
            return Promise.resolve(promised)
          }
          const result = {}
          const keyList =
            typeof keys === 'string' ? [keys] : Array.isArray(keys) ? keys : Object.keys(keys ?? {})
          for (const key of keyList) {
            if (Object.hasOwn(storage, key)) result[key] = storage[key]
            else if (keys && typeof keys === 'object' && !Array.isArray(keys))
              result[key] = keys[key]
          }
          callback(result)
        },
        set: (values, callback) => {
          Object.assign(storage, values)
          callback?.()
        },
        onChanged: { addListener: () => {}, removeListener: () => {} },
      },
    },
  }
  vi.stubGlobal('chrome', chromeStub)

  return {
    chrome: chromeStub,
    document,
    sentMessages,
    /** @returns {Function[]} */
    listeners: () => globalListeners,
    documentListeners,
    storage,
    window: windowStub,
  }
}

/** @returns {any} */
function createStorage() {
  const values = {}
  return new Proxy(values, {
    get(target, key) {
      if (key === 'getItem') return (name) => (Object.hasOwn(target, name) ? target[name] : null)
      if (key === 'setItem')
        return (name, value) => {
          target[name] = String(value)
        }
      if (key === 'removeItem')
        return (name) => {
          delete target[name]
        }
      return target[key]
    },
    set(target, key, value) {
      target[key] = String(value)
      return true
    },
    has(target, key) {
      return Object.hasOwn(target, key)
    },
  })
}

/**
 * Registers every `<script>`-injected global the shim page exposes so callers
 * can assert what production code did.
 */
export function readDispatchedDownloads(document, record) {
  const names = ['cpftDownloadMedia', 'cpftDownloadResult']
  for (const name of names) {
    if (record.has(name)) continue
    record.set(name, [])
    document.addEventListener(name, (event) => record.get(name).push(event.detail))
  }
  return record
}
