import { vi } from 'vitest'

import { createTree, installContentGlobals } from './dom.js'

/**
 * Boots the real content script and page script against the DOM shim so the
 * download bridge, timeline processing, and button feedback are exercised as
 * production code rather than reimplemented in the test.
 * @param {{
 *   settings?: Record<string, any>,
 *   downloadResponse?: any,
 *   sendMessageError?: string,
 *   fetchResponse?: () => any,
 * }} [options]
 */
export async function bootApp(options = {}) {
  const env = installContentGlobals({
    downloadResponse: options.downloadResponse ?? { success: true },
    sendMessageError: options.sendMessageError,
  })

  const cloneCalls = []
  if (options.fetchResponse) {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        const response = options.fetchResponse()
        const clone = response.clone
        return {
          ...response,
          clone: () => {
            cloneCalls.push(true)
            return clone()
          },
        }
      }),
    )
  }

  /** @type {{listeners: Function[]}[]} */
  const channels = []
  vi.stubGlobal(
    'BroadcastChannel',
    class BroadcastChannel {
      constructor(name) {
        this.name = name
        this.listeners = []
        channels.push(this)
      }
      addEventListener(type, listener) {
        if (type === 'message') this.listeners.push(listener)
      }
      postMessage(message) {
        this.lastMessage = message
      }
    },
  )
  let uuid = 0
  vi.stubGlobal('crypto', { randomUUID: () => `channel-${++uuid}` })

  // xweb entry script drives the page script down the xweb code path
  const $entry = env.document.createElement('script')
  $entry.setAttribute('src', 'https://abs.twimg.com/x-web/x-web/entry-client.test.js')
  env.document.documentElement.appendChild($entry)

  vi.resetModules()
  // content.js registers chrome.runtime.onMessage for reverse image search before
  // it adds the download bridge, so the fixture must keep that listener alive
  // @ts-expect-error content scripts are not ES modules
  await import('../../content.js')
  // @ts-expect-error content scripts are not ES modules
  await import('../../script.js')

  env.window.dispatchEvent({ type: 'message', data: { type: 'init', channelName: 'channel-1' } })
  await flush()
  const channel = channels[0]
  if (!channel) throw new Error('The page script never requested its config channel')

  channel.listeners.forEach((listener) => {
    listener({
      data: {
        type: 'initial',
        config: { enabled: true, settings: { downloadMedia: true, ...options.settings } },
      },
    })
  })
  await flush()

  return {
    channel,
    cloneCalls,
    document: env.document,
    sentMessages: env.sentMessages,
    /** Sends a settings change as content.js would */
    async updateSettings(settings) {
      for (const listener of channel.listeners) {
        listener({ data: { type: 'change', config: { settings } } })
      }
      await flush()
    },
  }
}

/**
 * Builds the `article` for a Tweet as X renders it: text, media, and actions.
 * @param {{id: string, media?: boolean, actions?: boolean, socialIcon?: string}} tweet
 */
export function buildArticle(tweet) {
  const $article = createTree([
    'article',
    {},
    [['div', { 'data-testid': 'tweetText', text: `Tweet ${tweet.id}` }]],
  ])
  if (tweet.socialIcon) {
    // X shows a repost/pinned/community marker above the Tweet body
    $article.insertBefore(
      createTree(['div', {}, [['svg', { 'data-icon': tweet.socialIcon }]]]),
      $article.firstChild,
    )
  }
  if (tweet.media !== false) {
    $article.appendChild(
      createTree([
        'div',
        { 'data-testid': 'tweetPhoto' },
        [['img', { src: `https://pbs.twimg.com/media/${tweet.id}.jpg` }]],
      ]),
    )
  }
  if (tweet.actions !== false) {
    $article.appendChild(
      createTree(['div', { role: 'group' }, [['div', { 'data-engagement-action': 'like' }]]]),
    )
  }
  return $article
}

/**
 * Builds a Tweet whose media is a video player, as X renders it: the status
 * permalink that identifies the Tweet, plus a player wrapper.
 * @param {{id: string, video?: boolean, author?: string}} spec
 */
export function buildVideoArticle(spec) {
  const $article = createTree([
    'article',
    {},
    [
      ['div', { 'data-testid': 'tweetText', text: `Tweet ${spec.id}` }],
      ['a', { href: `/${spec.author || 'alice'}/status/${spec.id}` }, [['time', { text: '1h' }]]],
    ],
  ])
  if (spec.video !== false) {
    $article.appendChild(
      createTree([
        'div',
        { 'data-testid': 'tweetPhoto' },
        [
          [
            'div',
            { 'data-testid': 'videoPlayer' },
            [['video', { src: `https://video.twimg.com/${spec.id}.mp4` }]],
          ],
        ],
      ]),
    )
  }
  $article.appendChild(
    createTree(['div', { role: 'group' }, [['div', { 'data-engagement-action': 'like' }]]]),
  )
  return $article
}

/**
 * Builds a Tweet whose body embeds a quote card, as both DOM dialects render it.
 * The quote card holds its own author name row and, optionally, its own media.
 * @param {{id: string, media?: boolean, quote: {id: string, media?: boolean}}} spec
 */
export function buildQuoteArticle(spec) {
  const $article = createTree([
    'article',
    {},
    [
      ['div', { 'data-testid': 'tweetText', text: `Tweet ${spec.id}` }],
      ['div', { 'data-testid': 'User-Name' }, [['span', { text: `@author${spec.id}` }]]],
    ],
  ])
  if (spec.media !== false) {
    $article.appendChild(
      createTree([
        'div',
        { 'data-testid': 'tweetPhoto' },
        [['img', { src: `https://pbs.twimg.com/media/${spec.id}.jpg` }]],
      ]),
    )
  }
  // X renders a quote as an embedded frame carrying the quoted author row
  const $quoteBody = createTree([
    'div',
    { 'data-slot': 'embedded-tweet-frame' },
    [
      ['div', { 'data-testid': 'User-Name' }, [['span', { text: `@author${spec.quote.id}` }]]],
      ['div', { 'data-testid': 'tweetText', text: `Quoted ${spec.quote.id}` }],
    ],
  ])
  if (spec.quote.media !== false) {
    $quoteBody.appendChild(
      createTree([
        'div',
        { 'data-testid': 'tweetPhoto' },
        [['img', { src: `https://pbs.twimg.com/media/${spec.quote.id}.jpg` }]],
      ]),
    )
  }
  $article.appendChild(createTree(['div', {}, [$quoteBody]]))
  $article.appendChild(
    createTree(['div', { role: 'group' }, [['div', { 'data-engagement-action': 'like' }]]]),
  )
  return $article
}

/**
 * Mounts an xweb Home timeline with the given Tweets.
 * Each Tweet wrapper mirrors X's `data-href` root and its engagement actions.
 * @param {any} document
 * @param {{author: string, id: string, media?: boolean, actions?: boolean, socialIcon?: string, article?: any}[]} tweets
 */
export function mountTimeline(document, tweets) {
  const title = createTree(['title', { text: 'Home / X' }])
  document.head.appendChild(title)
  document.title = 'Home / X'

  const list = createTree(['ul', {}])
  for (const tweet of tweets) {
    list.appendChild(buildRow(tweet, list.children.length))
  }
  const content = createTree(['div', { id: 'urt:home:for-you:1' }, [list]])
  const page = createTree(['div', {}, [['header', { 'data-page-header': '' }], content]])
  const main = createTree(['main', {}, [page]])
  document.body.appendChild(main)

  return {
    list,
    main,
    page,
    rows: list.children,
    tweets: list.children.map((row) => row.children[0]),
  }
}

/**
 * @param {{author: string, id: string, media?: boolean, actions?: boolean, socialIcon?: string, article?: any}} tweet
 * @param {number} index
 */
function buildRow(tweet, index) {
  return createTree([
    'li',
    { 'data-index': String(index) },
    [
      [
        'div',
        { 'data-href': `/${tweet.author}/status/${tweet.id}` },
        [tweet.article || buildArticle(tweet)],
      ],
    ],
  ])
}

/**
 * Appends another row, as X does when virtual scrolling mounts new Tweets.
 * @param {{list: any}} timeline
 * @param {{author: string, id: string}} tweet
 */
export function appendRow(timeline, tweet) {
  const row = buildRow(tweet, timeline.list.children.length)
  timeline.list.appendChild(row)
  return row.children[0]
}

/** Resolves after pending microtasks and timers have run */
export async function flush(times = 3) {
  for (let i = 0; i < times; i++) {
    // Under fake timers a real timeout would never settle
    if (vi.isFakeTimers()) await vi.advanceTimersByTimeAsync(1)
    else await new Promise((resolve) => setTimeout(resolve, 0))
  }
}

/**
 * Waits for a condition to hold, flushing in between.
 * @param {() => any} condition
 * @param {string} description
 * @param {number} [attempts]
 */
export async function waitFor(condition, description, attempts = 40) {
  for (let i = 0; i < attempts; i++) {
    const value = condition()
    if (value) return value
    await flush(1)
  }
  throw new Error(`Timed out waiting for ${description}`)
}

/**
 * Clicks an element through its registered listeners, as a user would.
 * @param {any} element
 */
export function click(element) {
  const event = {
    type: 'click',
    target: element,
    button: 0,
    defaultPrevented: false,
    preventDefault() {
      this.defaultPrevented = true
    },
    stopPropagation() {},
    stopImmediatePropagation() {},
  }
  for (const entry of [...element.listeners]) {
    if (entry.type !== 'click') continue
    entry.listener.call(element, event)
  }
  return event
}
