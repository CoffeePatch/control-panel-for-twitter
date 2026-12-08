import { describe, expect, test } from 'vitest'

import { bootBackground } from './helpers/background.js'

const MEDIA_URL = 'https://video.twimg.com/ext_tw_video/1001/vid/avc1/720x1280/video.mp4'

describe('Download transport: request settlement', () => {
  test('reports success with the download id once the browser accepts the request', async () => {
    const background = await bootBackground()
    const response = await background.send({
      type: 'DOWNLOAD_MEDIA',
      url: MEDIA_URL,
      filename: 'clip.mp4',
    })

    expect(response).toMatchObject({ success: true, downloadId: 1 })
    expect(background.chrome.downloads.download).toHaveBeenCalledTimes(1)
    expect(background.chrome.downloads.download.mock.calls[0][0]).toMatchObject({
      url: MEDIA_URL,
      filename: 'clip.mp4',
      conflictAction: 'uniquify',
    })
  })

  test('reports failure when the browser refuses the download', async () => {
    const background = await bootBackground()
    background.chrome.runtime.lastError = { message: 'Invalid filename' }
    background.chrome.downloads.download.mockImplementationOnce((_options, callback) =>
      callback(undefined),
    )

    const response = await background.send({
      type: 'DOWNLOAD_MEDIA',
      url: MEDIA_URL,
      filename: 'clip.mp4',
    })

    expect(response).toEqual({ success: false, error: 'Invalid filename' })
  })

  test('rejects unauthorized hosts before contacting the downloads API', async () => {
    const background = await bootBackground()
    const response = await background.send({
      type: 'DOWNLOAD_MEDIA',
      url: 'https://evil.example/media.mp4',
      filename: 'clip.mp4',
    })

    expect(response).toMatchObject({ success: false })
    expect(response.error).toContain('Unauthorized download host')
    expect(background.chrome.downloads.download).not.toHaveBeenCalled()
  })

  test('rejects non-https media URLs', async () => {
    const background = await bootBackground()
    const response = await background.send({
      type: 'DOWNLOAD_MEDIA',
      url: 'http://video.twimg.com/clip.mp4',
      filename: 'clip.mp4',
    })

    expect(response).toEqual({ success: false, error: 'Invalid media URL' })
  })
})

describe('Download transport: expired queued requests', () => {
  /**
   * Starts a download that never settles so the URL stays in flight, then queues
   * a second request for the same URL.
   * @param {Awaited<ReturnType<typeof bootBackground>>} background
   */
  function queueBehindInFlight(background) {
    background.chrome.downloads.download.mockImplementationOnce(() => {
      // Before onDeterminingFilename fires the entry remains in flight
    })
    const first = background.send({
      type: 'DOWNLOAD_MEDIA',
      url: MEDIA_URL,
      filename: 'first.mp4',
    })
    const second = background.send({
      type: 'DOWNLOAD_MEDIA',
      url: MEDIA_URL,
      filename: 'second.mp4',
    })
    return { first, second }
  }

  test('fails pruned queued requests instead of dropping them silently', async () => {
    const background = await bootBackground()
    const { first, second } = queueBehindInFlight(background)

    expect(background.chrome.downloads.download).toHaveBeenCalledTimes(1)

    // Age both entries past the wait window, then prune via a new request
    const realNow = Date.now
    const start = realNow()
    Date.now = () => start + 120000
    try {
      background.chrome.downloads.download.mockImplementationOnce((_options, callback) =>
        callback(9),
      )
      await background.send({
        type: 'DOWNLOAD_MEDIA',
        url: MEDIA_URL,
        filename: 'third.mp4',
      })
    } finally {
      Date.now = realNow
    }

    await expect(second).resolves.toEqual({
      success: false,
      error: 'Download request expired',
    })
    await expect(first).resolves.toEqual({
      success: false,
      error: 'Download request expired',
    })
  })

  test('a pruned request is settled at most once', async () => {
    const background = await bootBackground()
    // Never settles, so the entry stays in flight until it is pruned
    background.chrome.downloads.download.mockImplementationOnce(() => {})
    const responses = []
    background.deliver(
      { type: 'DOWNLOAD_MEDIA', url: MEDIA_URL, filename: 'first.mp4' },
      (response) => responses.push(response),
    )

    const realNow = Date.now
    const start = realNow()
    Date.now = () => start + 120000
    try {
      background.chrome.downloads.download.mockImplementation((_options, callback) => callback(2))
      // Pruning happens on the next request; it must not answer the first twice
      background.deliver(
        { type: 'DOWNLOAD_MEDIA', url: MEDIA_URL, filename: 'second.mp4' },
        () => {},
      )
      background.deliver(
        { type: 'DOWNLOAD_MEDIA', url: MEDIA_URL, filename: 'third.mp4' },
        () => {},
      )
    } finally {
      Date.now = realNow
    }

    expect(responses).toHaveLength(1)
    expect(responses[0]).toEqual({ success: false, error: 'Download request expired' })
  })
})

describe('Download transport: filename bookkeeping requires onDeterminingFilename', () => {
  test('registers no download listeners when the API is unavailable', async () => {
    const background = await bootBackground({ onDeterminingFilename: false })

    expect(background.events.onDeterminingFilename.listeners).toHaveLength(0)
    expect(background.events.onCreated.listeners).toHaveLength(0)
    expect(background.events.onErased.listeners).toHaveLength(0)
  })

  test('registers filename listeners when the API is available', async () => {
    const background = await bootBackground()

    expect(background.events.onDeterminingFilename.listeners).toHaveLength(1)
    expect(background.events.onCreated.listeners).toHaveLength(1)
    expect(background.events.onErased.listeners).toHaveLength(1)
  })

  test('reports acceptance immediately when filenames cannot be determined', async () => {
    const background = await bootBackground({ onDeterminingFilename: false })
    const responses = []
    background.deliver(
      { type: 'DOWNLOAD_MEDIA', url: MEDIA_URL, filename: 'clip.mp4' },
      (response) => responses.push(response),
    )

    expect(responses).toEqual([{ success: true, downloadId: 1 }])
  })

  test('applies the requested filename through onDeterminingFilename', async () => {
    const background = await bootBackground()
    background.deliver(
      {
        type: 'DOWNLOAD_MEDIA',
        url: MEDIA_URL,
        filename: 'my clip.mp4',
        subfolder: 'X/Media',
      },
      () => {},
    )

    const suggest = background.fireOnDeterminingFilename(1, { url: MEDIA_URL })

    expect(suggest).toHaveBeenCalledWith({
      filename: 'X/Media/my clip.mp4',
      conflictAction: 'uniquify',
    })
  })

  test('sanitizes filenames and subfolders before suggesting them', async () => {
    const background = await bootBackground()
    background.deliver(
      {
        type: 'DOWNLOAD_MEDIA',
        url: MEDIA_URL,
        filename: '../ev:il?.mp4',
        subfolder: '..//nested/../folder',
      },
      () => {},
    )

    const suggest = background.fireOnDeterminingFilename(1, { url: MEDIA_URL })
    const suggestion = suggest.mock.calls[0][0]

    // Traversal segments are dropped and path separators are replaced
    expect(suggestion.filename).toBe('nested/folder/ev_il_.mp4')
    expect(suggestion.filename).not.toContain('evil')
    expect(suggestion.filename).not.toContain('..')
  })

  test('keeps same-URL downloads in order so each filename is applied once', async () => {
    const background = await bootBackground()
    background.chrome.downloads.download.mockImplementationOnce(() => {})

    background.deliver({ type: 'DOWNLOAD_MEDIA', url: MEDIA_URL, filename: 'one.mp4' }, () => {})
    background.deliver({ type: 'DOWNLOAD_MEDIA', url: MEDIA_URL, filename: 'two.mp4' }, () => {})

    // Only the first request is sent until its filename has been determined
    expect(background.chrome.downloads.download).toHaveBeenCalledTimes(1)
    background.fireOnDeterminingFilename(1, { url: MEDIA_URL })

    expect(background.chrome.downloads.download).toHaveBeenCalledTimes(2)
    expect(background.chrome.downloads.download.mock.calls[1][0].filename).toBe('two.mp4')
  })
})

describe('Download transport: terminal completion and interruption tracking', () => {
  test('notifies the originating tab when onChanged reports complete with nonzero bytes', async () => {
    const background = await bootBackground()
    background.downloadItems.set(1, {
      id: 1,
      byExtensionId: 'test-extension',
      bytesReceived: 4096,
      fileSize: 4096,
      url: MEDIA_URL,
    })

    const response = await background.send(
      { type: 'DOWNLOAD_MEDIA', requestId: 'req-1', url: MEDIA_URL, filename: 'clip.mp4' },
      { tab: { id: 42 } },
    )
    expect(response).toEqual({ success: true, downloadId: 1 })
    expect(background.chrome.tabs.sendMessage).not.toHaveBeenCalled()

    background.fireOnChanged({ id: 1, state: { current: 'complete' } })
    await new Promise((r) => setTimeout(r, 10))

    expect(background.chrome.tabs.sendMessage).toHaveBeenCalledTimes(1)
    expect(background.chrome.tabs.sendMessage.mock.calls[0][0]).toBe(42)
    expect(background.chrome.tabs.sendMessage.mock.calls[0][1]).toEqual({
      type: 'DOWNLOAD_STATUS',
      downloadId: 1,
      requestId: 'req-1',
      url: MEDIA_URL,
      status: 'complete',
      error: undefined,
    })
  })

  test('notifies the originating tab with the browser error when onChanged reports interrupted', async () => {
    const background = await bootBackground()
    background.downloadItems.set(1, {
      id: 1,
      byExtensionId: 'test-extension',
      bytesReceived: 0,
      fileSize: 0,
      error: 'SERVER_UNAUTHORIZED',
      url: MEDIA_URL,
    })

    await background.send(
      { type: 'DOWNLOAD_MEDIA', requestId: 'req-2', url: MEDIA_URL, filename: 'clip.mp4' },
      { tab: { id: 99 } },
    )

    background.fireOnChanged({
      id: 1,
      state: { current: 'interrupted' },
      error: { current: 'SERVER_UNAUTHORIZED' },
    })
    await new Promise((r) => setTimeout(r, 10))

    expect(background.chrome.tabs.sendMessage).toHaveBeenCalledTimes(1)
    expect(background.chrome.tabs.sendMessage.mock.calls[0][1]).toEqual({
      type: 'DOWNLOAD_STATUS',
      downloadId: 1,
      requestId: 'req-2',
      url: MEDIA_URL,
      status: 'interrupted',
      error: 'SERVER_UNAUTHORIZED',
    })
  })

  test('ignores unrelated browser downloads and deduplicates repeated terminal events', async () => {
    const background = await bootBackground()
    background.downloadItems.set(77, {
      id: 77,
      byExtensionId: 'other-extension',
      bytesReceived: 100,
      url: 'https://example.com/file.bin',
    })
    background.fireOnChanged({ id: 77, state: { current: 'complete' } })
    await new Promise((r) => setTimeout(r, 10))
    expect(background.chrome.tabs.sendMessage).not.toHaveBeenCalled()

    background.downloadItems.set(1, {
      id: 1,
      byExtensionId: 'test-extension',
      bytesReceived: 512,
      url: MEDIA_URL,
    })
    await background.send(
      { type: 'DOWNLOAD_MEDIA', requestId: 'req-3', url: MEDIA_URL, filename: 'clip.mp4' },
      { tab: { id: 12 } },
    )
    background.fireOnChanged({ id: 1, state: { current: 'complete' } })
    background.fireOnChanged({ id: 1, state: { current: 'complete' } })
    await new Promise((r) => setTimeout(r, 10))

    expect(background.chrome.tabs.sendMessage).toHaveBeenCalledTimes(1)
  })

  test('recovers active download tracking from session storage after MV3 service-worker suspension', async () => {
    const background = await bootBackground({
      sessionStorage: {
        cpftActiveDownloads: {
          55: { requestId: 'req-sw-55', tabId: 77, url: MEDIA_URL },
        },
      },
    })
    background.downloadItems.set(55, {
      id: 55,
      byExtensionId: 'test-extension',
      bytesReceived: 2048,
      fileSize: 2048,
      url: MEDIA_URL,
    })

    background.fireOnChanged({ id: 55, state: { current: 'complete' } })
    await new Promise((r) => setTimeout(r, 10))

    expect(background.chrome.tabs.sendMessage).toHaveBeenCalledWith(
      77,
      {
        type: 'DOWNLOAD_STATUS',
        downloadId: 55,
        requestId: 'req-sw-55',
        url: MEDIA_URL,
        status: 'complete',
        error: undefined,
      },
      expect.any(Function),
    )
    expect(background.sessionStorage.cpftActiveDownloads['55']).toBeUndefined()
  })
})
