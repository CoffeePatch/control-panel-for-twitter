import { afterEach, describe, expect, test, vi } from 'vitest'

import {
  appendRow,
  bootApp,
  buildArticle,
  buildQuoteArticle,
  click,
  flush,
  mountTimeline,
  waitFor,
} from './helpers/app.js'
import { createTree } from './helpers/dom.js'

const DOWNLOAD_BUTTON = '.cpft_download_action'

/** @param {any} element */
function buttonTitle(element) {
  return element.getAttribute('title')
}

afterEach(() => {
  vi.useRealTimers()
})

describe('Page script: xweb generic timeline download buttons', () => {
  test('adds one download button to each timeline Tweet that has media', async () => {
    const app = await bootApp({ settings: { downloadMedia: true } })
    const timeline = mountTimeline(app.document, [
      { author: 'alice', id: '1001' },
      { author: 'bob', id: '2002' },
      { author: 'carol', id: '3003', media: false },
    ])

    await waitFor(
      () => app.document.querySelectorAll(DOWNLOAD_BUTTON).length === 2,
      'download buttons on media Tweets',
    )

    expect(timeline.tweets[0].querySelectorAll(DOWNLOAD_BUTTON)).toHaveLength(1)
    expect(timeline.tweets[1].querySelectorAll(DOWNLOAD_BUTTON)).toHaveLength(1)
    expect(timeline.tweets[2].querySelectorAll(DOWNLOAD_BUTTON)).toHaveLength(0)
  })

  test('does not add buttons when the download setting is disabled', async () => {
    const app = await bootApp({ settings: { downloadMedia: false } })
    const timeline = mountTimeline(app.document, [{ author: 'alice', id: '1001' }])
    await flush(6)

    expect(timeline.tweets[0].querySelectorAll(DOWNLOAD_BUTTON)).toHaveLength(0)
  })

  test('adds and removes buttons when the setting is toggled mid-session', async () => {
    const app = await bootApp({ settings: { downloadMedia: false } })
    const timeline = mountTimeline(app.document, [{ author: 'alice', id: '1001' }])
    await flush(6)
    expect(timeline.tweets[0].querySelectorAll(DOWNLOAD_BUTTON)).toHaveLength(0)

    await app.updateSettings({ downloadMedia: true })
    await waitFor(
      () => timeline.tweets[0].querySelectorAll(DOWNLOAD_BUTTON).length === 1,
      'button after enabling',
    )

    await app.updateSettings({ downloadMedia: false })
    await waitFor(
      () => timeline.tweets[0].querySelectorAll(DOWNLOAD_BUTTON).length === 0,
      'button after disabling',
    )
  })

  test('does not add buttons to Tweets hidden by timeline filtering', async () => {
    // Reposts are hidden on the Home timeline by default
    const app = await bootApp({ settings: { downloadMedia: true } })
    const timeline = mountTimeline(app.document, [
      { author: 'alice', id: '1001' },
      { author: 'bob', id: '2002', socialIcon: 'icon-repost-fill' },
    ])

    await waitFor(() => app.document.querySelectorAll(DOWNLOAD_BUTTON).length >= 1, 'button')
    await flush(6)

    const [regular, repost] = timeline.tweets
    expect(regular.querySelectorAll(DOWNLOAD_BUTTON)).toHaveLength(1)
    // HiddenTweets are marked on the Tweet wrapper itself
    expect(repost.classList.contains('HiddenTweet')).toBe(true)
    expect(repost.querySelectorAll(DOWNLOAD_BUTTON)).toHaveLength(0)
  })

  test('keeps the button for reposts when the setting shows them', async () => {
    const app = await bootApp({ settings: { downloadMedia: true, retweets: 'ignore' } })
    const timeline = mountTimeline(app.document, [
      { author: 'alice', id: '1001' },
      { author: 'bob', id: '2002', socialIcon: 'icon-repost-fill' },
    ])

    await waitFor(
      () => app.document.querySelectorAll(DOWNLOAD_BUTTON).length === 2,
      'buttons on both Tweets',
    )
    expect(timeline.tweets[1].querySelectorAll(DOWNLOAD_BUTTON)).toHaveLength(1)
  })

  test('adds a button to Tweets mounted later while scrolling', async () => {
    const app = await bootApp({ settings: { downloadMedia: true } })
    const timeline = mountTimeline(app.document, [{ author: 'alice', id: '1001' }])
    await waitFor(() => app.document.querySelectorAll(DOWNLOAD_BUTTON).length === 1, 'first button')

    const nextTweet = appendRow(timeline, { author: 'bob', id: '2002' })

    await waitFor(
      () => app.document.querySelectorAll(DOWNLOAD_BUTTON).length === 2,
      'button on the newly mounted Tweet',
    )
    expect(nextTweet.querySelector(DOWNLOAD_BUTTON)).not.toBeNull()
  })

  test('never adds duplicate buttons for the same Tweet', async () => {
    const app = await bootApp({ settings: { downloadMedia: true } })
    const timeline = mountTimeline(app.document, [{ author: 'alice', id: '1001' }])
    await waitFor(() => app.document.querySelectorAll(DOWNLOAD_BUTTON).length === 1, 'button')

    // Re-mounting and repeated row processing must not stack buttons
    appendRow(timeline, { author: 'bob', id: '2002' })
    await flush(6)
    appendRow(timeline, { author: 'carol', id: '3003' })
    await flush(6)

    for (const $tweet of app.document.querySelectorAll('div[data-href]')) {
      expect($tweet.querySelectorAll(DOWNLOAD_BUTTON).length).toBeLessThanOrEqual(1)
    }
  })

  test('re-adds a lost button when X reuses a mounted Tweet element', async () => {
    const app = await bootApp({ settings: { downloadMedia: true } })
    const timeline = mountTimeline(app.document, [{ author: 'alice', id: '1001' }])
    await waitFor(() => app.document.querySelectorAll(DOWNLOAD_BUTTON).length === 1, 'button')

    // X reuses the mounted wrapper for a different Tweet and swaps its article
    const $tweet = timeline.tweets[0]
    $tweet.setAttribute('data-href', '/bob/status/2002')
    $tweet.querySelector('article').remove()
    $tweet.appendChild(buildArticle({ id: '2002' }))

    await flush(6)
    expect($tweet.querySelectorAll(DOWNLOAD_BUTTON)).toHaveLength(0)

    // The next mounted row triggers the passive sweep that restores the button
    appendRow(timeline, { author: 'carol', id: '3003' })
    await waitFor(
      () => $tweet.querySelectorAll(DOWNLOAD_BUTTON).length === 1,
      'restored download button',
    )
  })
})

describe('Page script: download button feedback', () => {
  test('shows Downloading on initiation and only reports complete after terminal status', async () => {
    const app = await bootApp({
      settings: { downloadMedia: true },
      downloadResponse: { success: true, downloadId: 10 },
    })
    const timeline = mountTimeline(app.document, [{ author: 'alice', id: '1001' }])
    const $button = await waitFor(
      () => timeline.tweets[0].querySelector(`${DOWNLOAD_BUTTON} button`),
      'download button',
    )

    click($button)
    expect($button.disabled).toBe(true)

    await waitFor(() => buttonTitle($button) === 'Downloading...', 'downloading state')
    expect($button.getAttribute('class')).toContain('cpft_loading')
    expect($button.getAttribute('class')).not.toContain('cpft_success')
    expect(app.sentMessages).toHaveLength(1)

    app.document.dispatchEvent({
      type: 'cpftDownloadStatus',
      detail: {
        downloadId: 10,
        requestId: app.sentMessages[0].requestId,
        url: app.sentMessages[0].url,
        status: 'complete',
      },
    })

    await waitFor(() => $button.getAttribute('class').includes('cpft_success'), 'complete state')
    expect(buttonTitle($button)).toBe('Download complete')
  })

  test('reports a refused download as a failure', async () => {
    vi.useFakeTimers()
    const app = await bootApp({
      settings: { downloadMedia: true },
      downloadResponse: { success: false, error: 'Unauthorized download host: evil.example' },
    })
    const timeline = mountTimeline(app.document, [{ author: 'alice', id: '1001' }])
    const $button = await waitFor(
      () => timeline.tweets[0].querySelector(`${DOWNLOAD_BUTTON} button`),
      'download button',
    )

    click($button)
    await waitFor(() => $button.getAttribute('class').includes('cpft_error'), 'error state')

    expect(buttonTitle($button)).toBe('Download failed: Unauthorized download host: evil.example')
    // The button recovers so the user can retry: no permanent spinner
    await vi.advanceTimersByTimeAsync(3000)
    expect($button.disabled).toBe(false)
    expect($button.getAttribute('class')).not.toContain('cpft_error')
  })

  test('reports a messaging failure as a failure', async () => {
    const app = await bootApp({
      settings: { downloadMedia: true },
      sendMessageError: 'Extension context invalidated',
    })
    const timeline = mountTimeline(app.document, [{ author: 'alice', id: '1001' }])
    const $button = await waitFor(
      () => timeline.tweets[0].querySelector(`${DOWNLOAD_BUTTON} button`),
      'download button',
    )

    click($button)
    await waitFor(() => $button.getAttribute('class').includes('cpft_error'), 'error state')
    expect(buttonTitle($button)).toBe('Download failed: Extension context invalidated')
  })

  test('re-enables the button when the Tweet has no resolvable media', async () => {
    vi.useFakeTimers()
    const app = await bootApp({ settings: { downloadMedia: true } })
    const timeline = mountTimeline(app.document, [{ author: 'alice', id: '1001', media: false }])
    const $tweet = timeline.tweets[0]
    // A photo link makes the Tweet look downloadable, but resolves to no media
    $tweet.insertBefore(
      createTree(['a', { href: '/alice/status/1001/photo/1' }]),
      $tweet.children[1],
    )

    const $button = await waitFor(
      () => $tweet.querySelector(`${DOWNLOAD_BUTTON} button`),
      'download button',
    )
    click($button)

    await waitFor(() => buttonTitle($button) === 'Media not available', 'media missing state')
    expect($button.disabled).toBe(true)
    // The failure has to clear itself, or the button would stay stuck forever
    await vi.advanceTimersByTimeAsync(2600)
    expect($button.disabled).toBe(false)
    expect(buttonTitle($button)).toBe('Download media')
    expect($button.getAttribute('class')).not.toContain('cpft_error')
  })

  test('does not miss a result that arrives synchronously', async () => {
    const app = await bootApp({
      settings: { downloadMedia: true },
      downloadResponse: { success: true, downloadId: 21 },
    })
    // The bridge answers before requestMediaDownloads returns, as a fast
    // background service worker can
    const dispatch = app.document.dispatchEvent.bind(app.document)
    app.document.dispatchEvent = (event) => {
      dispatch(event)
      if (event.type === 'cpftDownloadMedia') {
        dispatch({
          type: 'cpftDownloadResult',
          detail: {
            requestId: event.detail.requestId,
            url: event.detail.url,
            success: true,
            downloadId: 21,
          },
        })
        dispatch({
          type: 'cpftDownloadStatus',
          detail: {
            downloadId: 21,
            requestId: event.detail.requestId,
            url: event.detail.url,
            status: 'complete',
          },
        })
      }
    }

    const timeline = mountTimeline(app.document, [{ author: 'alice', id: '1001' }])
    const $button = await waitFor(
      () => timeline.tweets[0].querySelector(`${DOWNLOAD_BUTTON} button`),
      'download button',
    )

    click($button)
    await waitFor(() => $button.getAttribute('class').includes('cpft_success'), 'success state')
    expect(buttonTitle($button)).toBe('Download complete')
  })

  test('submits every media item of a multi-media Tweet and waits for all to complete', async () => {
    let nextId = 30
    const app = await bootApp({
      settings: { downloadMedia: true },
      downloadResponse: { success: true },
    })
    const timeline = mountTimeline(app.document, [{ author: 'alice', id: '1001' }])
    const $tweet = timeline.tweets[0]
    // A second image becomes discoverable through the DOM fallback
    const $media = $tweet.querySelector('[data-testid="tweetPhoto"]')
    const secondImage = app.document.createElement('img')
    secondImage.setAttribute('src', 'https://pbs.twimg.com/media/1001b.jpg')
    $media.appendChild(secondImage)

    const $button = await waitFor(
      () => $tweet.querySelector(`${DOWNLOAD_BUTTON} button`),
      'download button',
    )
    click($button)
    await waitFor(() => app.sentMessages.length === 2, 'two download submissions')
    await waitFor(() => buttonTitle($button) === 'Downloading...', 'downloading state')

    for (const msg of app.sentMessages) {
      app.document.dispatchEvent({
        type: 'cpftDownloadStatus',
        detail: {
          downloadId: nextId++,
          requestId: msg.requestId,
          url: msg.url,
          status: 'complete',
        },
      })
    }

    await waitFor(() => $button.getAttribute('class').includes('cpft_success'), 'success state')

    const urls = app.sentMessages.map((message) => message.url).sort()
    expect(urls).toEqual([
      'https://pbs.twimg.com/media/1001.jpg?format=jpg&name=orig',
      'https://pbs.twimg.com/media/1001b.jpg?format=jpg&name=orig',
    ])
  })
})

describe('Page script: media response extraction gating', () => {
  /** @returns {any} */
  function apiResponse() {
    const body = JSON.stringify({
      data: { tweetResult: { result: { __typename: 'Tweet', rest_id: '1001', legacy: {} } } },
    })
    return {
      ok: true,
      status: 200,
      text: async () => body,
      clone() {
        return {
          text: async () => body,
        }
      },
    }
  }

  test('parses API responses for download metadata when downloads are enabled', async () => {
    const app = await bootApp({
      settings: { downloadMedia: true, mediaView: 'default' },
      fetchResponse: apiResponse,
    })

    await globalThis.fetch('https://x.com/i/api/graphql/abc/HomeTimeline')
    await flush(4)

    expect(app.cloneCalls.length).toBe(1)
  })

  test('skips parsing API responses when no feature consumes the metadata', async () => {
    const app = await bootApp({
      settings: { downloadMedia: false, mediaView: 'default' },
      fetchResponse: apiResponse,
    })

    await globalThis.fetch('https://x.com/i/api/graphql/abc/HomeTimeline')
    await flush(4)

    expect(app.cloneCalls).toEqual([])
  })

  test('still parses API responses when the full-view media grid needs entities', async () => {
    const app = await bootApp({
      settings: { downloadMedia: false, mediaView: 'full' },
      fetchResponse: apiResponse,
    })

    await globalThis.fetch('https://x.com/i/api/graphql/abc/HomeTimeline')
    await flush(4)

    expect(app.cloneCalls.length).toBe(1)
  })

  test('picks the extraction up when downloads are enabled mid-session', async () => {
    const app = await bootApp({
      settings: { downloadMedia: false, mediaView: 'default' },
      fetchResponse: apiResponse,
    })

    await globalThis.fetch('https://x.com/i/api/graphql/abc/HomeTimeline')
    await flush(4)
    expect(app.cloneCalls).toEqual([])

    await app.updateSettings({ downloadMedia: true })
    await flush(4)
    await globalThis.fetch('https://x.com/i/api/graphql/abc/HomeTimeline')
    await flush(4)

    expect(app.cloneCalls.length).toBe(1)
  })
})

describe('Page script: quote Tweet download controls', () => {
  /**
   * Mounts a quote Tweet and returns its two candidate controls.
   * @param {{media?: boolean, quote: {media?: boolean}}} spec
   */
  async function mountQuote(app, spec) {
    const article = buildQuoteArticle({
      id: '1001',
      media: spec.media,
      quote: { id: '2002', media: spec.quote.media },
    })
    const timeline = mountTimeline(app.document, [{ author: 'alice', id: '1001', article }])
    await flush(10)
    const $tweet = timeline.tweets[0]
    return {
      $tweet,
      $actionBar: $tweet.querySelector(`${DOWNLOAD_BUTTON} button`),
      $quoteCard: $tweet.querySelector('.cpft_quote_download_action button'),
    }
  }

  test('omits the quote control when the parent has no media of its own', async () => {
    const app = await bootApp({ settings: { downloadMedia: true } })
    const { $actionBar, $quoteCard } = await mountQuote(app, {
      media: false,
      quote: { media: true },
    })

    // The primary button already reaches the quoted media, so it is the only control
    expect($actionBar).not.toBeNull()
    expect($quoteCard).toBeNull()
  })

  test('the primary control downloads the quoted media in that case', async () => {
    const app = await bootApp({ settings: { downloadMedia: true } })
    const { $actionBar } = await mountQuote(app, { media: false, quote: { media: true } })

    click($actionBar)
    await flush(10)

    expect(app.sentMessages.map((message) => message.url)).toEqual([
      'https://pbs.twimg.com/media/2002.jpg?format=jpg&name=orig',
    ])
  })

  test('keeps both controls when the parent has distinct media', async () => {
    const app = await bootApp({ settings: { downloadMedia: true } })
    const { $actionBar, $quoteCard, $tweet } = await mountQuote(app, {
      media: true,
      quote: { media: true },
    })

    // Distinct media must stay reachable from both places
    expect($actionBar).not.toBeNull()
    expect($quoteCard).not.toBeNull()

    click($actionBar)
    await flush(10)
    const parentMedia = app.sentMessages.map((message) => message.url)
    expect(parentMedia).toContain('https://pbs.twimg.com/media/1001.jpg?format=jpg&name=orig')

    app.sentMessages.length = 0
    click($tweet.querySelector('.cpft_quote_download_action button'))
    await flush(10)
    expect(app.sentMessages.map((message) => message.url)).toEqual([
      'https://pbs.twimg.com/media/2002.jpg?format=jpg&name=orig',
    ])
  })

  test('adds no controls when neither Tweet has media', async () => {
    const app = await bootApp({ settings: { downloadMedia: true } })
    const { $actionBar, $quoteCard } = await mountQuote(app, {
      media: false,
      quote: { media: false },
    })

    expect($actionBar).toBeNull()
    expect($quoteCard).toBeNull()
  })

  test('adds no quote control when the download setting is off', async () => {
    const app = await bootApp({ settings: { downloadMedia: false } })
    const { $quoteCard } = await mountQuote(app, { media: true, quote: { media: true } })

    expect($quoteCard).toBeNull()
  })
})

describe('Page script: image URL normalization and two-phase failure regressions', () => {
  test('preserves PNG, JPEG, WebP, query params, and avoids corrupting non-X or malformed URLs', async () => {
    const app = await bootApp({
      settings: { downloadMedia: true },
      downloadResponse: { success: true },
    })
    const timeline = mountTimeline(app.document, [{ author: 'alice', id: '1001', media: false }])
    const $tweet = timeline.tweets[0]
    const $photos = [
      'https://pbs.twimg.com/media/HY5nj8UaUAAZO5r.png',
      'https://pbs.twimg.com/media/HQtAHD-bsAApn7P.jpg',
      'https://pbs.twimg.com/media/WebpAsset.webp',
      'https://pbs.twimg.com/media/QueryAsset?format=png&name=small&tag=1',
      'https://pbs.twimg.com/media/NoNameParam?format=webp',
    ]
    for (const src of $photos) {
      const img = app.document.createElement('img')
      img.setAttribute('src', src)
      $tweet.appendChild(img)
    }

    const $button = await waitFor(
      () => $tweet.querySelector(`${DOWNLOAD_BUTTON} button`),
      'download button',
    )
    click($button)
    await waitFor(() => app.sentMessages.length === 5, '5 normalized image downloads')

    expect(app.sentMessages.map((m) => [m.url, m.filename.split('.').pop()])).toEqual([
      ['https://pbs.twimg.com/media/HY5nj8UaUAAZO5r.png?format=png&name=orig', 'png'],
      ['https://pbs.twimg.com/media/HQtAHD-bsAApn7P.jpg?format=jpg&name=orig', 'jpg'],
      ['https://pbs.twimg.com/media/WebpAsset.webp?format=webp&name=orig', 'webp'],
      ['https://pbs.twimg.com/media/QueryAsset?format=png&name=orig&tag=1', 'png'],
      ['https://pbs.twimg.com/media/NoNameParam?format=webp&name=orig', 'webp'],
    ])
  })

  test('reports interrupted downloads with the actual browser error reason', async () => {
    const app = await bootApp({
      settings: { downloadMedia: true },
      downloadResponse: { success: true, downloadId: 88 },
    })
    const timeline = mountTimeline(app.document, [{ author: 'alice', id: '1001' }])
    const $button = await waitFor(
      () => timeline.tweets[0].querySelector(`${DOWNLOAD_BUTTON} button`),
      'download button',
    )

    click($button)
    await waitFor(() => buttonTitle($button) === 'Downloading...', 'downloading state')

    app.document.dispatchEvent({
      type: 'cpftDownloadStatus',
      detail: {
        downloadId: 88,
        requestId: app.sentMessages[0].requestId,
        url: app.sentMessages[0].url,
        status: 'interrupted',
        error: 'SERVER_UNAUTHORIZED',
      },
    })

    await waitFor(() => $button.getAttribute('class').includes('cpft_error'), 'error state')
    expect(buttonTitle($button)).toBe('Download failed: SERVER_UNAUTHORIZED')
  })

  test('tracks concurrent downloads of the same URL independently and handles early completion race', async () => {
    const app = await bootApp({
      settings: { downloadMedia: true },
      downloadResponse: { success: true },
    })
    const timeline = mountTimeline(app.document, [
      { author: 'alice', id: '1001' },
      { author: 'bob', id: '2002' },
    ])
    // Make second tweet point to the same media URL as first tweet
    const img2 = timeline.tweets[1].querySelector('img[src*="pbs.twimg.com/media/"]')
    img2.setAttribute('src', 'https://pbs.twimg.com/media/1001.jpg')

    const $btn1 = await waitFor(
      () => timeline.tweets[0].querySelector(`${DOWNLOAD_BUTTON} button`),
      'btn1',
    )
    const $btn2 = await waitFor(
      () => timeline.tweets[1].querySelector(`${DOWNLOAD_BUTTON} button`),
      'btn2',
    )

    click($btn1)
    click($btn2)
    await waitFor(() => app.sentMessages.length === 2, 'two concurrent submissions')
    expect(app.sentMessages[0].requestId).not.toBe(app.sentMessages[1].requestId)

    // Complete first request only; second button must remain Downloading...
    app.document.dispatchEvent({
      type: 'cpftDownloadStatus',
      detail: {
        requestId: app.sentMessages[0].requestId,
        url: app.sentMessages[0].url,
        status: 'complete',
      },
    })
    await waitFor(() => $btn1.getAttribute('class').includes('cpft_success'), 'btn1 complete')
    expect(buttonTitle($btn2)).toBe('Downloading...')

    // Complete second request
    app.document.dispatchEvent({
      type: 'cpftDownloadStatus',
      detail: {
        requestId: app.sentMessages[1].requestId,
        url: app.sentMessages[1].url,
        status: 'complete',
      },
    })
    await waitFor(() => $btn2.getAttribute('class').includes('cpft_success'), 'btn2 complete')
  })

  test('handles early completion arriving before cpftDownloadResult', async () => {
    const app = await bootApp({
      settings: { downloadMedia: true },
      downloadResponse: { success: true, downloadId: 501 },
    })
    const dispatch = app.document.dispatchEvent.bind(app.document)
    app.document.dispatchEvent = (event) => {
      if (event.type === 'cpftDownloadMedia') {
        // Fire terminal status BEFORE cpftDownloadResult
        dispatch({
          type: 'cpftDownloadStatus',
          detail: {
            downloadId: 501,
            requestId: event.detail.requestId,
            url: event.detail.url,
            status: 'complete',
          },
        })
      }
      dispatch(event)
    }

    const timeline = mountTimeline(app.document, [{ author: 'alice', id: '1001' }])
    const $button = await waitFor(
      () => timeline.tweets[0].querySelector(`${DOWNLOAD_BUTTON} button`),
      'download button',
    )
    click($button)
    await waitFor(() => $button.getAttribute('class').includes('cpft_success'), 'early complete')
    expect(buttonTitle($button)).toBe('Download complete')
  })

  test('reports partial failure when one file of a multi-file Tweet is interrupted', async () => {
    const app = await bootApp({
      settings: { downloadMedia: true },
      downloadResponse: { success: true },
    })
    const timeline = mountTimeline(app.document, [{ author: 'alice', id: '1001' }])
    const $tweet = timeline.tweets[0]
    const $media = $tweet.querySelector('[data-testid="tweetPhoto"]')
    const secondImage = app.document.createElement('img')
    secondImage.setAttribute('src', 'https://pbs.twimg.com/media/1001b.png')
    $media.appendChild(secondImage)

    const $button = await waitFor(
      () => $tweet.querySelector(`${DOWNLOAD_BUTTON} button`),
      'download button',
    )
    click($button)
    await waitFor(() => app.sentMessages.length === 2, 'two submissions')

    app.document.dispatchEvent({
      type: 'cpftDownloadStatus',
      detail: { requestId: app.sentMessages[0].requestId, status: 'complete' },
    })
    // Still downloading the second file
    expect($button.getAttribute('class')).not.toContain('cpft_success')
    expect($button.getAttribute('class')).not.toContain('cpft_error')

    app.document.dispatchEvent({
      type: 'cpftDownloadStatus',
      detail: {
        requestId: app.sentMessages[1].requestId,
        status: 'interrupted',
        error: 'SERVER_UNAUTHORIZED',
      },
    })
    await waitFor(() => $button.getAttribute('class').includes('cpft_error'), 'partial error')
    expect(buttonTitle($button)).toBe('Downloaded 1 of 2 files')
  })
})
