const params = new URLSearchParams(location.search)
const id = params.get('id')
const provider = params.get('provider')
const statusEl = document.getElementById('statusText')
const errorEl = document.getElementById('errorText')

function showError(msg) {
  if (statusEl) statusEl.textContent = 'Reverse search failed'
  if (errorEl) errorEl.textContent = msg
}

async function dataUrlToFile(dataUrl) {
  const res = await fetch(dataUrl)
  const blob = await res.blob()
  const ext = blob.type === 'image/jpeg' ? 'jpg' : 'png'
  return new File([blob], `frame.${ext}`, { type: blob.type || 'image/png' })
}

async function submitToGoogleLens(file) {
  if (statusEl) statusEl.textContent = 'Opening Google Lens...'
  const form = /** @type {HTMLFormElement | null} */ (document.getElementById('lensForm'))
  const input = /** @type {HTMLInputElement | null} */ (document.getElementById('lensFileInput'))
  if (!form || !input) {
    showError('Lens upload form unavailable')
    return
  }
  const dt = new DataTransfer()
  dt.items.add(file)
  input.files = dt.files
  form.submit()
}

async function submitToYandex(file) {
  if (statusEl) statusEl.textContent = 'Uploading frame to Yandex Images...'
  const formData = new FormData()
  formData.append('upfile', file, file.name)
  const endpoint =
    'https://yandex.com/images/search?rpt=imageview&format=json&request=' +
    encodeURIComponent(JSON.stringify({ blocks: [{ block: 'b-page_type_search-by-image__link' }] }))
  const response = await fetch(endpoint, {
    method: 'POST',
    body: formData,
  })
  if (!response.ok) {
    throw new Error(`Yandex upload failed: HTTP ${response.status}`)
  }
  const json = await response.json()
  const blockParams = json?.blocks?.[0]?.params
  if (!blockParams?.cbirId && !blockParams?.originalImageUrl) {
    throw new Error('Yandex upload did not return cbirId')
  }
  const searchUrl = new URL('https://yandex.com/images/search')
  searchUrl.searchParams.set('rpt', 'imageview')
  if (blockParams.cbirId) searchUrl.searchParams.set('cbir_id', blockParams.cbirId)
  if (blockParams.originalImageUrl) searchUrl.searchParams.set('url', blockParams.originalImageUrl)
  location.replace(searchUrl.toString())
}

async function run() {
  if (!id || !provider) {
    showError('Missing search request parameters')
    return
  }
  const data = await new Promise((resolve) => {
    chrome.runtime.sendMessage({ type: 'GET_REVERSE_SEARCH_FRAME', id }, (resp) => {
      if (chrome.runtime.lastError) {
        resolve(null)
      } else {
        resolve(resp)
      }
    })
  })
  if (!data?.frameDataUrl) {
    showError('Captured frame expired or unavailable')
    return
  }
  const file = await dataUrlToFile(data.frameDataUrl)
  if (provider === 'lens') {
    await submitToGoogleLens(file)
  } else if (provider === 'yandex') {
    await submitToYandex(file)
  } else {
    showError(`Unsupported provider: ${provider}`)
  }
}

run().catch((err) => showError(err?.message || String(err)))
