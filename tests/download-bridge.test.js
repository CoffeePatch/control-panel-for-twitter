import { describe, expect, test, vi } from 'vitest'

import { installContentGlobals } from './helpers/dom.js'

/**
 * Loads the real content script and returns the `cpftDownloadResult` events it
 * dispatched plus the messages it forwarded to the background.
 * @param {{downloadResponse?: any, sendMessageError?: string}} [options]
 */
async function bootContentScript(options = {}) {
  const env = installContentGlobals(options)
  const results = []
  env.document.addEventListener('cpftDownloadResult', (event) => results.push(event.detail))

  vi.resetModules()
  // content.js calls chrome.runtime.onMessage.addListener for reverse image
  // search before registering the download bridge, so the fixture must accept it
  // @ts-expect-error content scripts are not ES modules
  await import('../content.js')

  return { env, results }
}

/** @param {any} env @param {any} detail */
function requestDownload(env, detail) {
  env.document.dispatchEvent({ type: 'cpftDownloadMedia', detail })
}

describe('Content bridge: download results reported to the page script', () => {
  test('reports accepted downloads as successful', async () => {
    const { env, results } = await bootContentScript({
      downloadResponse: { success: true, downloadId: 3 },
    })

    requestDownload(env, {
      url: 'https://video.twimg.com/clip.mp4',
      filename: 'clip.mp4',
      subfolder: '',
    })

    expect(env.sentMessages).toHaveLength(1)
    expect(env.sentMessages[0]).toEqual({
      type: 'DOWNLOAD_MEDIA',
      url: 'https://video.twimg.com/clip.mp4',
      filename: 'clip.mp4',
      subfolder: '',
    })
    expect(results).toEqual([{ url: 'https://video.twimg.com/clip.mp4', success: true }])
  })

  test('reports background success:false instead of ignoring it', async () => {
    const { env, results } = await bootContentScript({
      downloadResponse: { success: false, error: 'Unauthorized download host: evil.example' },
    })

    requestDownload(env, {
      url: 'https://video.twimg.com/clip.mp4',
      filename: 'clip.mp4',
      subfolder: '',
    })

    expect(results).toEqual([
      {
        url: 'https://video.twimg.com/clip.mp4',
        success: false,
        error: 'Unauthorized download host: evil.example',
      },
    ])
  })

  test('reports messaging failures instead of ignoring them', async () => {
    const { env, results } = await bootContentScript({
      sendMessageError: 'Receiving end does not exist',
    })

    requestDownload(env, {
      url: 'https://video.twimg.com/clip.mp4',
      filename: 'clip.mp4',
      subfolder: '',
    })

    expect(results).toEqual([
      {
        url: 'https://video.twimg.com/clip.mp4',
        success: false,
        error: 'Receiving end does not exist',
      },
    ])
  })

  test('rejects unauthorized hosts without contacting the background', async () => {
    const { env, results } = await bootContentScript()

    requestDownload(env, {
      url: 'https://evil.example/clip.mp4',
      filename: 'clip.mp4',
      subfolder: '',
    })

    expect(env.sentMessages).toEqual([])
    expect(results).toEqual([])
  })

  test('ignores non-https media URLs', async () => {
    const { env, results } = await bootContentScript()

    requestDownload(env, {
      url: 'http://video.twimg.com/clip.mp4',
      filename: 'clip.mp4',
      subfolder: '',
    })

    expect(env.sentMessages).toEqual([])
    expect(results).toEqual([])
  })
})
