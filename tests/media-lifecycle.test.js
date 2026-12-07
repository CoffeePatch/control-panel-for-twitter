import { afterEach, describe, expect, test, vi } from 'vitest'

import { bootApp, flush, mountTimeline, waitFor } from './helpers/app.js'
import { createTree } from './helpers/dom.js'

const TWEET_ID = '9090'
const RETRY_MS = 1200

/** @param {Array<Record<string, any>>} media */
function mediaResponse(media) {
  const payload = {
    data: {
      tweetResult: {
        result: {
          __typename: 'Tweet',
          rest_id: TWEET_ID,
          legacy: { extended_entities: { media } },
        },
      },
    },
  }
  const body = JSON.stringify(payload)
  return () => ({
    ok: true,
    status: 200,
    text: async () => body,
    clone: () => ({ text: async () => body }),
  })
}

/** @param {string} suffix */
function videoEntity(suffix = 'a') {
  return {
    type: 'video',
    media_url_https: `https://pbs.twimg.com/am/${TWEET_ID}${suffix}.jpg`,
    original_info: { width: 720, height: 1280 },
    sizes: { large: { w: 720, h: 1280 } },
    video_info: { variants: [] },
  }
}

/** @param {string} suffix */
function photoEntity(suffix = 'b') {
  return {
    type: 'photo',
    media_url_https: `https://pbs.twimg.com/media/${TWEET_ID}${suffix}.jpg`,
    original_info: { width: 1000, height: 800 },
    sizes: { large: { w: 1000, h: 800 } },
  }
}

/**
 * Builds a Tweet article the way X renders media: a group wrapper holding the
 * picture containers, so a media container is discoverable.
 * @param {('video'|'photo')[]} kinds which media has actually rendered
 */
function mediaArticle(kinds) {
  const $mediaGroup = createTree(['div', { 'data-media-group': '' }])
  for (const kind of kinds) {
    $mediaGroup.appendChild(
      kind === 'video'
        ? createTree([
            'div',
            { 'data-testid': 'tweetPhoto' },
            [
              [
                'div',
                { 'data-testid': 'videoPlayer' },
                [['video', { src: `https://video.twimg.com/${TWEET_ID}.mp4` }]],
              ],
            ],
          ])
        : createTree([
            'div',
            { 'data-testid': 'tweetPhoto' },
            [['img', { src: `https://pbs.twimg.com/media/${TWEET_ID}b.jpg` }]],
          ]),
    )
  }
  return createTree([
    'article',
    { 'data-testid': 'tweet' },
    [
      ['div', { 'data-testid': 'tweetText', text: 'media Tweet' }],
      ['a', { href: `/alice/status/${TWEET_ID}` }, [['time', { text: '1h' }]]],
      $mediaGroup,
      ['div', { role: 'group' }, [['div', { 'data-engagement-action': 'like' }]]],
    ],
  ])
}

/**
 * Boots the page script with one media Tweet mounted. `entities` describes what
 * the API says the Tweet contains; `rendered` describes what X actually put in
 * the DOM, which is deliberately allowed to differ.
 * @param {{
 *   entities: any[],
 *   rendered: ('video'|'photo')[],
 *   settings?: Record<string, any>,
 *   switchToFullView?: boolean,
 * }} options
 */
async function mountMediaTweet({ entities, rendered, settings = {}, switchToFullView = false }) {
  const app = await bootApp({
    settings: { mediaView: 'default', ...settings },
    fetchResponse: mediaResponse(entities),
  })
  const timeline = mountTimeline(app.document, [
    { author: 'alice', id: TWEET_ID, article: mediaArticle(rendered) },
  ])
  await flush(6)
  await globalThis.fetch('https://x.com/i/api/graphql/abc/HomeTimeline')
  await flush(6)
  if (switchToFullView) {
    await app.updateSettings({ mediaView: 'full' })
    await flush(10)
  }
  // The page script processes the `article`, not the surrounding timeline row
  return { app, $tweet: timeline.tweets[0].querySelector('article') }
}

/**
 * Starts the extension with media processing on, which is what schedules the
 * wait for a late video player.
 * @param {any} app
 */
async function enableMediaProcessing(app) {
  // A media-view change is what makes the page script re-run its media pass
  await app.updateSettings({ mediaView: 'full' })
  await flush(6)
}

/**
 * Turns the extension off through the config channel, as content.js does.
 * @param {any} app
 */
async function disableApp(app) {
  for (const listener of app.channel.listeners) {
    listener({ data: { type: 'change', config: { enabled: false, settings: {} } } })
  }
  await flush(4)
}

/**
 * Collects the CSS the page script actually injected into the document.
 * @param {any} document
 * @returns {string}
 */
function injectedCss(document) {
  return Array.from(document.head.children)
    .filter((el) => el.localName === 'style')
    .map((el) => el.textContent)
    .join('\n')
}

afterEach(() => {
  vi.useRealTimers()
})

describe('Media lifecycle: delayed video mounting', () => {
  test('waits for a player that has not rendered yet, then gives up on its own', async () => {
    vi.useFakeTimers()
    // The API promises two videos, X has rendered one player so far
    const { app, $tweet } = await mountMediaTweet({
      entities: [videoEntity('a'), videoEntity('b')],
      rendered: ['video'],
    })
    await enableMediaProcessing(app)

    expect(/** @type {any} */ ($tweet)._cpftVideoMountRetry).toBeTruthy()

    // A few attempts later the wait stops instead of polling forever
    for (let i = 0; i < 5; i++) {
      await vi.advanceTimersByTimeAsync(RETRY_MS + 1)
    }
    expect(/** @type {any} */ ($tweet)._cpftVideoMountRetry).toBeUndefined()
  })

  test('stops waiting as soon as the missing player mounts', async () => {
    vi.useFakeTimers()
    const { app, $tweet } = await mountMediaTweet({
      entities: [videoEntity('a'), videoEntity('b')],
      rendered: ['video'],
    })
    await enableMediaProcessing(app)
    const waiting = /** @type {any} */ ($tweet)._cpftVideoMountRetry
    expect(waiting).toBeTruthy()

    $tweet
      .querySelector('[data-media-group]')
      .appendChild(
        createTree([
          'div',
          { 'data-testid': 'tweetPhoto' },
          [
            [
              'div',
              { 'data-testid': 'videoPlayer' },
              [['video', { src: 'https://video.twimg.com/second.mp4' }]],
            ],
          ],
        ]),
      )
    await flush(4)

    expect(/** @type {any} */ ($tweet)._cpftVideoMountRetry).toBeUndefined()
  })

  test('does not start a second wait for a section that is already waiting', async () => {
    vi.useFakeTimers()
    const { app, $tweet } = await mountMediaTweet({
      entities: [videoEntity('a'), videoEntity('b')],
      rendered: ['video'],
    })
    await enableMediaProcessing(app)
    const waiting = /** @type {any} */ ($tweet)._cpftVideoMountRetry
    expect(waiting).toBeTruthy()

    // A settings pass reprocesses the Tweet while the first wait is still live
    await app.updateSettings({ mediaView: 'full' })
    await flush(4)

    expect(/** @type {any} */ ($tweet)._cpftVideoMountRetry).toBe(waiting)
  })
})

describe('Media lifecycle: single-video observer ownership', () => {
  test('reuses one observer per Tweet and releases it when the extension is turned off', async () => {
    const { app, $tweet } = await mountMediaTweet({
      entities: [videoEntity()],
      rendered: ['video'],
    })
    await enableMediaProcessing(app)

    await waitFor(() => /** @type {any} */ ($tweet)._cpftVideoObserver, 'single video observer')
    const observer = /** @type {any} */ ($tweet)._cpftVideoObserver

    await app.updateSettings({ mediaView: 'default' })
    await flush(4)
    expect(/** @type {any} */ ($tweet)._cpftVideoObserver).toBe(observer)

    await disableApp(app)

    expect(/** @type {any} */ ($tweet)._cpftVideoObserver).toBeUndefined()
    expect($tweet.dataset.cpftVideoObserved).toBeUndefined()
  })

  test('does not leave the old observer running after the extension is turned off', async () => {
    const { app, $tweet } = await mountMediaTweet({
      entities: [videoEntity()],
      rendered: ['video'],
    })
    await enableMediaProcessing(app)
    await waitFor(() => /** @type {any} */ ($tweet)._cpftVideoObserver, 'single video observer')

    await disableApp(app)
    // The observer registry is emptied by teardown, so a later mutation cannot
    // reach the disabled Tweet's handler
    const $video = $tweet.querySelector('video')
    expect($video).toBeTruthy()
    expect(/** @type {any} */ ($tweet).dataset.cpftVideoObserved).toBeUndefined()
  })
})

describe('Media lifecycle: Full View reparenting', () => {
  test('moves the video player into the grid and restores it afterwards', async () => {
    const { app, $tweet } = await mountMediaTweet({
      entities: [videoEntity('a'), photoEntity('b')],
      rendered: ['video', 'photo'],
      switchToFullView: true,
    })

    const $videoPlayer = $tweet.querySelector('[data-testid="videoPlayer"]')
    expect($videoPlayer.closest('.cpft-fullview-container')).not.toBeNull()
    expect($tweet.querySelectorAll('.cpft-fullview-container')).toHaveLength(1)
    expect($tweet.querySelector('.cpft-original-media-hidden')).not.toBeNull()

    // Leaving Full View puts the player back where React tracks it
    await app.updateSettings({ mediaView: 'default' })
    await flush(10)

    expect($tweet.querySelector('[data-testid="videoPlayer"]')).toBe($videoPlayer)
    expect($videoPlayer.closest('.cpft-fullview-container')).toBeNull()
    expect($tweet.querySelectorAll('.cpft-fullview-container')).toHaveLength(0)
    expect($videoPlayer.closest('.cpft-original-media-hidden')).toBeNull()
    expect($tweet.querySelector('.cpft-original-media-hidden')).toBeNull()
  })

  test('injects the rule that hides the native media while the grid is shown', async () => {
    // The class alone does nothing: without this rule the native media layout
    // stays visible and renders alongside the custom grid
    const { app } = await mountMediaTweet({
      entities: [videoEntity('a'), photoEntity('b')],
      rendered: ['video', 'photo'],
      switchToFullView: true,
    })

    const css = injectedCss(app.document)
    expect(css).toMatch(/\.cpft-original-media-hidden\s*\{[^}]*display:\s*none\s*!important/)
    // The grid itself must stay visible, so it is never given the hiding class
    expect(css).toMatch(/\.cpft-fullview-container\s*\{[^}]*display:\s*grid/)
  })

  test('does not inject the hiding rule when Full View is off', async () => {
    const { app } = await mountMediaTweet({
      entities: [videoEntity('a'), photoEntity('b')],
      rendered: ['video', 'photo'],
    })

    const $tweet = app.document.querySelector('article [data-media-group]')
    expect($tweet.closest('.cpft-original-media-hidden')).toBeNull()
    expect(injectedCss(app.document)).not.toMatch(/\.cpft-original-media-hidden\s*\{/)
  })

  test('keeps the hiding rule across a Full View teardown and re-entry', async () => {
    const { app, $tweet } = await mountMediaTweet({
      entities: [videoEntity('a'), photoEntity('b')],
      rendered: ['video', 'photo'],
      switchToFullView: true,
    })
    expect($tweet.querySelector('.cpft-original-media-hidden')).not.toBeNull()

    // Leaving and re-entering Full View rebuilds the stylesheet each time
    await app.updateSettings({ mediaView: 'default' })
    await flush(10)
    expect($tweet.querySelector('.cpft-original-media-hidden')).toBeNull()
    // Default View hides nothing, so the class must not survive teardown
    expect(injectedCss(app.document)).not.toMatch(/\.cpft-original-media-hidden\s*\{/)

    await app.updateSettings({ mediaView: 'full' })
    await flush(10)
    const $hidden = $tweet.querySelector('.cpft-original-media-hidden')
    expect($hidden).not.toBeNull()
    expect(injectedCss(app.document)).toMatch(/\.cpft-original-media-hidden\s*\{/)
  })

  test('every Full View stylesheet block emits the hiding rule', async () => {
    // The shim only boots the xweb page script, but both dialects generate their
    // own Full View stylesheets. Each block must reference the shared rule, or
    // that dialect renders the native media alongside the grid.
    const fs = await import('node:fs')
    const path = await import('node:path')
    const source = fs.readFileSync(path.resolve(process.cwd(), 'script.js'), 'utf-8')

    // Runtime branches also test isFullViewEnabled(); only the CSS builders push
    // a Full View stylesheet block, and each of those must start with the rule
    const blocks = source
      .split('if (isFullViewEnabled()) {')
      .slice(1)
      .filter((block) => block.trimStart().startsWith('cssRules.push('))
    expect(blocks).toHaveLength(3)
    for (const block of blocks) {
      expect(block.slice(0, 200)).toContain('HIDDEN_ORIGINAL_MEDIA_CSS')
    }
    // The rule itself must hide, not merely decorate
    expect(source).toMatch(/\.cpft-original-media-hidden\s*\{\s*display:\s*none\s*!important/)
  })

  test('keeps its bookkeeping when there is nowhere safe to restore a player', async () => {
    const { app, $tweet } = await mountMediaTweet({
      entities: [videoEntity('a'), photoEntity('b')],
      rendered: ['video', 'photo'],
      switchToFullView: true,
    })
    const $videoPlayer = /** @type {any} */ ($tweet.querySelector('[data-testid="videoPlayer"]'))
    expect($videoPlayer.closest('.cpft-fullview-container')).not.toBeNull()
    const $originalParent = $videoPlayer._cpftOriginalParent
    expect($originalParent).toBeTruthy()

    // X re-rendered the media wrapper while the grid was showing, so the place
    // the player came from is gone and so is its placeholder
    $originalParent.remove()
    $videoPlayer._cpftPlaceholder?.remove()

    // Leaving Full View tries to restore the player with nowhere to put it
    await app.updateSettings({ mediaView: 'default' })
    await flush(10)

    // No guessed parent takes ownership of the React-owned player, a single
    // restore pass does not discard the markers, and the player stays usable
    // where it is
    expect($videoPlayer._cpftOriginalParent).toBeTruthy()
    expect($videoPlayer.isConnected).toBe(true)
    expect($videoPlayer.parentElement).not.toBe($tweet)
  })
})
