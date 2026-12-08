import { vi } from 'vitest'

/**
 * Minimal `chrome` API surface used by background.js, with the download and
 * messaging events exposed so tests can drive them.
 * @param {{manifestVersion?: 2 | 3, version?: string, onDeterminingFilename?: boolean, sessionStorage?: Record<string, any>, downloadItems?: Map<number, any>}} [options]
 */
export function createBackgroundChromeMock(options = {}) {
  const { manifestVersion = 3, version = '4.99.0', onDeterminingFilename = true } = options
  const storage = {}
  const sessionStorage = { ...(options.sessionStorage || {}) }
  const downloadItems = options.downloadItems || new Map()

  /** @returns {{addListener: Function, listeners: Function[]}} */
  const event = () => {
    /** @type {Function[]} */
    const listeners = []
    return { listeners, addListener: vi.fn((listener) => listeners.push(listener)) }
  }

  const events = {
    onMessage: event(),
    onInstalled: event(),
    onStartup: event(),
    onStorageChanged: event(),
    onAlarm: event(),
    onContextMenuClicked: event(),
    onCreated: event(),
    onDeterminingFilename: event(),
    onErased: event(),
    onChanged: event(),
  }

  const downloads = {
    download: vi.fn((_options, callback) => callback(1)),
    search: vi.fn((query, callback) => {
      const item = typeof query?.id === 'number' ? downloadItems.get(query.id) : undefined
      callback?.(item ? [item] : [])
    }),
    onCreated: events.onCreated,
    onErased: events.onErased,
    onChanged: events.onChanged,
  }
  if (onDeterminingFilename) downloads.onDeterminingFilename = events.onDeterminingFilename

  const chromeMock = {
    action: { setIcon: vi.fn(), setTitle: vi.fn(), setBadgeText: vi.fn() },
    alarms: {
      clear: vi.fn((_name, callback) => callback?.(true)),
      create: vi.fn(),
      get: vi.fn((_name, callback) => callback?.(undefined)),
      onAlarm: events.onAlarm,
    },
    contextMenus: {
      create: vi.fn(),
      onClicked: events.onContextMenuClicked,
      removeAll: vi.fn((callback) => callback?.()),
    },
    downloads,
    i18n: { getMessage: vi.fn((key) => key) },
    runtime: {
      getManifest: () => ({ manifest_version: manifestVersion, version }),
      id: 'test-extension',
      lastError: undefined,
      onInstalled: events.onInstalled,
      onMessage: events.onMessage,
      onStartup: events.onStartup,
      sendMessage: vi.fn(),
    },
    storage: {
      local: {
        get: vi.fn((keys, callback) => {
          const result = {}
          const keyList =
            typeof keys === 'string' ? [keys] : Array.isArray(keys) ? keys : Object.keys(keys ?? {})
          for (const key of keyList) {
            if (Object.hasOwn(storage, key)) result[key] = storage[key]
            else if (keys && typeof keys === 'object' && !Array.isArray(keys))
              result[key] = keys[key]
          }
          callback?.(result)
        }),
        set: vi.fn((values, callback) => {
          Object.assign(storage, values)
          callback?.()
        }),
        onChanged: events.onStorageChanged,
      },
      session: {
        get: vi.fn((keys, callback) => {
          const result = {}
          const keyList =
            typeof keys === 'string' ? [keys] : Array.isArray(keys) ? keys : Object.keys(keys ?? {})
          for (const key of keyList) {
            if (Object.hasOwn(sessionStorage, key)) result[key] = sessionStorage[key]
          }
          callback?.(result)
        }),
        set: vi.fn((values, callback) => {
          Object.assign(sessionStorage, values)
          callback?.()
        }),
      },
    },
    tabs: { create: vi.fn(), sendMessage: vi.fn((_tabId, _msg, cb) => cb?.()) },
  }

  return { chrome: chromeMock, events, storage, sessionStorage, downloadItems }
}

/**
 * Loads background.js against the mock and returns the registered message
 * listener plus helpers to drive download lifecycle events.
 * @param {{manifestVersion?: 2 | 3, version?: string, onDeterminingFilename?: boolean, sessionStorage?: Record<string, any>, downloadItems?: Map<number, any>}} [options]
 */
export async function bootBackground(options = {}) {
  const mock = createBackgroundChromeMock(options)
  vi.stubGlobal('chrome', mock.chrome)
  vi.stubGlobal('location', {
    protocol: 'chrome-extension:',
    href: 'chrome-extension://test-extension/background.js',
  })
  vi.resetModules()
  await import('../../background.js')
  await Promise.resolve()

  // background.js registers the download bridge; the shared settings sync adds
  // its own listener. Identify the bridge instead of assuming it is the only one.
  const messageListeners = mock.events.onMessage.listeners.filter(
    (listener) =>
      listener({ type: 'GET_REVERSE_SEARCH_FRAME', id: 'probe' }, {}, () => {}) === false,
  )
  if (messageListeners.length !== 1) {
    throw new Error(`Expected one download bridge listener, got ${messageListeners.length}`)
  }

  return {
    ...mock,
    /**
     * Delivers a message to the download bridge without awaiting the response.
     * @param {any} message
     * @param {(response: any) => void} sendResponse
     */
    deliver(message, sendResponse) {
      return messageListeners[0](message, {}, sendResponse)
    },
    /**
     * Sends a message exactly as chrome.runtime.sendMessage would and resolves
     * with the response body.
     * @param {any} message
     */
    send(message, sender = {}) {
      return new Promise((resolve) => {
        let settled = false
        const sendResponse = (response) => {
          if (settled) throw new Error('sendResponse called twice')
          settled = true
          resolve(response)
        }
        const keepChannelOpen = messageListeners[0](message, sender, sendResponse)
        if (keepChannelOpen !== true && !settled) resolve(undefined)
      })
    },
    /** @param {Record<string, any>} delta */
    fireOnChanged(delta) {
      for (const listener of mock.events.onChanged.listeners) {
        listener(delta)
      }
    },
    /** @param {number} [downloadId] */
    fireOnDeterminingFilename(downloadId, item = {}) {
      const suggest = vi.fn()
      for (const listener of mock.events.onDeterminingFilename.listeners) {
        listener(
          { id: downloadId, url: item.url, byExtensionId: 'test-extension', ...item },
          suggest,
        )
      }
      return suggest
    },
    /** @param {number} downloadId @param {Record<string, any>} [item] */
    fireOnCreated(downloadId, item = {}) {
      for (const listener of mock.events.onCreated.listeners) {
        listener({
          id: downloadId,
          url: item.url,
          byExtensionId: 'test-extension',
          ...item,
        })
      }
    },
  }
}
