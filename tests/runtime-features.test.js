import { describe, expect, test } from 'vitest'

describe('Options width state machine transitions', () => {
  function simulateOptionsWidthChange(initialSettings, change) {
    const config = { settings: { ...initialSettings } }
    const changedSettings = { ...change }

    for (const [k, v] of Object.entries(changedSettings)) {
      config.settings[k] = v
    }

    // Logic identical to options.js onFormChanged
    if ('timelineWidth' in changedSettings) {
      const isFull = changedSettings.timelineWidth === 'full'
      config.settings.fullWidthContent = changedSettings.fullWidthContent = isFull
    } else if ('fullWidthContent' in changedSettings) {
      if (changedSettings.fullWidthContent) {
        config.settings.timelineWidth = changedSettings.timelineWidth = 'full'
      } else if (config.settings.timelineWidth === 'full') {
        config.settings.timelineWidth = changedSettings.timelineWidth = 'default'
      }
    }

    return config.settings
  }

  test('selecting Full from Default activates full width and sets fullWidthContent=true', () => {
    const initial = { timelineWidth: 'default', fullWidthContent: false }
    const result = simulateOptionsWidthChange(initial, { timelineWidth: 'full' })
    expect(result.timelineWidth).toBe('full')
    expect(result.fullWidthContent).toBe(true)
  })

  test('selecting 800px from Default sets fullWidthContent=false', () => {
    const initial = { timelineWidth: 'default', fullWidthContent: false }
    const result = simulateOptionsWidthChange(initial, { timelineWidth: '800' })
    expect(result.timelineWidth).toBe('800')
    expect(result.fullWidthContent).toBe(false)
  })

  test('transition: selecting 800px and then selecting Full activates full width', () => {
    const state1 = simulateOptionsWidthChange(
      { timelineWidth: 'default', fullWidthContent: false },
      { timelineWidth: '800' },
    )
    expect(state1.timelineWidth).toBe('800')
    expect(state1.fullWidthContent).toBe(false)

    const state2 = simulateOptionsWidthChange(state1, { timelineWidth: 'full' })
    expect(state2.timelineWidth).toBe('full')
    expect(state2.fullWidthContent).toBe(true)
  })

  test('transition: selecting Full and then selecting 800px restores 800px layout', () => {
    const state1 = simulateOptionsWidthChange(
      { timelineWidth: 'default', fullWidthContent: false },
      { timelineWidth: 'full' },
    )
    expect(state1.timelineWidth).toBe('full')
    expect(state1.fullWidthContent).toBe(true)

    const state2 = simulateOptionsWidthChange(state1, { timelineWidth: '800' })
    expect(state2.timelineWidth).toBe('800')
    expect(state2.fullWidthContent).toBe(false)
  })

  test('transition: selecting Default sets fullWidthContent=false', () => {
    const state1 = simulateOptionsWidthChange(
      { timelineWidth: 'full', fullWidthContent: true },
      { timelineWidth: 'default' },
    )
    expect(state1.timelineWidth).toBe('default')
    expect(state1.fullWidthContent).toBe(false)
  })
})

describe('isFullWidthTimeline evaluation logic', () => {
  function isFullWidthTimeline(settings) {
    if (typeof settings === 'undefined') return false
    return (
      settings.timelineWidth === 'full' ||
      (settings.timelineWidth === 'default' && Boolean(settings.fullWidthContent))
    )
  }

  test('returns true for timelineWidth: full regardless of fullWidthContent', () => {
    expect(isFullWidthTimeline({ timelineWidth: 'full', fullWidthContent: false })).toBe(true)
    expect(isFullWidthTimeline({ timelineWidth: 'full', fullWidthContent: true })).toBe(true)
  })

  test('returns true for timelineWidth: default when fullWidthContent: true', () => {
    expect(isFullWidthTimeline({ timelineWidth: 'default', fullWidthContent: true })).toBe(true)
  })

  test('returns false for numeric widths even if fullWidthContent is accidentally true', () => {
    expect(isFullWidthTimeline({ timelineWidth: '650', fullWidthContent: true })).toBe(false)
    expect(isFullWidthTimeline({ timelineWidth: '700', fullWidthContent: true })).toBe(false)
    expect(isFullWidthTimeline({ timelineWidth: '750', fullWidthContent: true })).toBe(false)
    expect(isFullWidthTimeline({ timelineWidth: '800', fullWidthContent: true })).toBe(false)
  })

  test('returns false for default width with fullWidthContent: false', () => {
    expect(isFullWidthTimeline({ timelineWidth: 'default', fullWidthContent: false })).toBe(false)
  })
})

describe('Open selected links URL domain validation', () => {
  function isValidTwitterUrl(url) {
    if (!url || typeof url !== 'string') return false
    try {
      const parsed = new URL(url.startsWith('http') ? url : `https://x.com${url}`)
      const host = parsed.hostname.toLowerCase()
      return (
        host === 'twitter.com' ||
        host.endsWith('.twitter.com') ||
        host === 'x.com' ||
        host.endsWith('.x.com')
      )
    } catch {
      return false
    }
  }

  test('allows x.com and twitter.com URLs', () => {
    expect(isValidTwitterUrl('https://x.com/username')).toBe(true)
    expect(isValidTwitterUrl('https://twitter.com/username/status/123')).toBe(true)
    expect(isValidTwitterUrl('https://pro.x.com/i/chat')).toBe(true)
    expect(isValidTwitterUrl('/username/status/123')).toBe(true)
  })

  test('rejects external or malicious domains and protocol tricks', () => {
    expect(isValidTwitterUrl('https://evil.com/phishing')).toBe(false)
    expect(isValidTwitterUrl('https://x.com.attacker.com/steal')).toBe(false)
    expect(isValidTwitterUrl('https://twitter.com.attacker.com')).toBe(false)
    expect(isValidTwitterUrl('javascript:alert(1)')).toBe(false)
    expect(isValidTwitterUrl('data:text/html,evil')).toBe(false)
    expect(isValidTwitterUrl('')).toBe(false)
    expect(isValidTwitterUrl(null)).toBe(false)
  })
})

describe('Context menu video copy/open text recognition across languages', () => {
  function isExactCopyVideoText(text) {
    if (!text || typeof text !== 'string') return false
    const trimmed = text.trim().toLowerCase()
    if (trimmed.length > 45 || trimmed.length < 3) return false
    return (
      trimmed === 'copy video address' ||
      trimmed === 'copy video link' ||
      trimmed === 'copy video url' ||
      trimmed.startsWith('copy video') ||
      trimmed.includes('copiar dirección') ||
      trimmed.includes("copier l'adresse") ||
      trimmed.includes("copia l'indirizzo") ||
      trimmed.includes('動画のアドレス') ||
      trimmed.includes('動画アドレス') ||
      trimmed.includes('동영상 주소') ||
      trimmed.includes('复制视频地址') ||
      trimmed.includes('複製影片網址')
    )
  }

  function isEquivalentOpenVideoText(text) {
    if (!text || typeof text !== 'string') return false
    const trimmed = text.trim().toLowerCase()
    if (trimmed.length > 50 || trimmed.length < 3) return false
    return (
      trimmed === 'open video in new tab' ||
      trimmed === 'open in new tab' ||
      trimmed === 'abrir video en una nueva pestaña' ||
      trimmed === 'abrir vídeo en una nueva pestaña' ||
      trimmed === 'abrir en una nueva pestaña' ||
      trimmed === 'ouvrir la vidéo dans un nouvel onglet' ||
      trimmed === 'ouvrir la video dans un nouvel onglet' ||
      trimmed === 'ouvrir dans un nouvel onglet' ||
      trimmed === 'apri video in una nuova scheda' ||
      trimmed === 'apri in una nuova scheda' ||
      trimmed === '新しいタブで動画を開く' ||
      trimmed === '新しいタブで開く' ||
      trimmed === '새 탭에서 동영상 열기' ||
      trimmed === '새 탭에서 열기' ||
      trimmed === '在新标签页中打开视频' ||
      trimmed === '在新标签页中打开' ||
      trimmed === '在新分頁中開啟影片' ||
      trimmed === '在新分頁中開啟'
    )
  }

  test('recognizes exact copy video texts in multiple languages', () => {
    expect(isExactCopyVideoText('Copy video address')).toBe(true)
    expect(isExactCopyVideoText('Copiar dirección de video')).toBe(true)
    expect(isExactCopyVideoText("Copier l'adresse de la vidéo")).toBe(true)
    expect(isExactCopyVideoText("Copia l'indirizzo del video")).toBe(true)
    expect(isExactCopyVideoText('動画のアドレスをコピー')).toBe(true)
    expect(isExactCopyVideoText('동영상 주소 복사')).toBe(true)
    expect(isExactCopyVideoText('复制视频地址')).toBe(true)
    expect(isExactCopyVideoText('複製影片網址')).toBe(true)
  })

  test('recognizes equivalent open video in new tab texts', () => {
    expect(isEquivalentOpenVideoText('Open video in new tab')).toBe(true)
    expect(isEquivalentOpenVideoText('Abrir video en una nueva pestaña')).toBe(true)
    expect(isEquivalentOpenVideoText('Ouvrir la vidéo dans un nouvel onglet')).toBe(true)
    expect(isEquivalentOpenVideoText('新しいタブで動画を開く')).toBe(true)
    expect(isEquivalentOpenVideoText('새 탭에서 동영상 열기')).toBe(true)
    expect(isEquivalentOpenVideoText('在新标签页中打开视频')).toBe(true)
  })

  test('rejects unrelated menu item texts', () => {
    expect(isExactCopyVideoText('Copy link to Tweet')).toBe(false)
    expect(isExactCopyVideoText('Download media')).toBe(false)
    expect(isEquivalentOpenVideoText('View Tweet analytics')).toBe(false)
    expect(isEquivalentOpenVideoText('Embed Tweet')).toBe(false)
  })
})

describe('Navigation label text resolution and deduplication logic', () => {
  function getNavLabelText({ testId = '', ariaLabel = '', href = '' }) {
    if (testId === 'AppTabBar_Home_Link' || testId.includes('Home')) return 'Home'
    if (testId === 'AppTabBar_Explore_Link' || testId.includes('Explore')) return 'Explore'
    if (testId === 'AppTabBar_Notifications_Link' || testId.includes('Notifications'))
      return 'Notifications'
    if (testId === 'AppTabBar_DirectMessage_Link' || testId.includes('DirectMessage')) {
      return href.includes('/i/chat') ? 'Chat' : 'Messages'
    }
    if (testId === 'AppTabBar_Profile_Link' || testId.includes('Profile')) return 'Profile'
    if (testId === 'AppTabBar_More_Menu' || testId.includes('More')) return 'More'
    if (testId.includes('premium')) return 'Premium'
    if (testId.includes('Bookmarks')) return 'Bookmarks'
    if (testId.includes('Lists')) return 'Lists'
    if (testId.includes('Communities')) return 'Communities'

    if (ariaLabel) {
      const clean = ariaLabel.replace(/\s*\([^)]*\)/g, '').trim()
      const lower = clean.toLowerCase()
      if (lower === 'search and explore') return 'Explore'
      if (lower === 'more menu items') return 'More'
      if (lower.startsWith('direct messages')) {
        return href.includes('/i/chat') ? 'Chat' : 'Messages'
      }
      return clean
    }

    if (href) {
      const path = href.split('x.com').pop()?.split('?')[0]
      if (path === '/home') return 'Home'
      if (path === '/explore') return 'Explore'
      if (path === '/notifications') return 'Notifications'
      if (path === '/i/chat') return 'Chat'
      if (path === '/i/grok') return 'Grok'
      if (path === '/i/history') return 'History'
      if (path?.includes('/creators/studio')) return 'Creator Studio'
      if (path?.includes('/premium')) return 'Premium'
      if (path === '/i/bookmarks') return 'Bookmarks'
      if (path === '/i/lists') return 'Lists'
      if (path === '/i/communities') return 'Communities'
    }

    return ''
  }

  test('resolves standard nav items correctly by data-testid', () => {
    expect(getNavLabelText({ testId: 'AppTabBar_Home_Link' })).toBe('Home')
    expect(getNavLabelText({ testId: 'AppTabBar_Explore_Link' })).toBe('Explore')
    expect(getNavLabelText({ testId: 'AppTabBar_Notifications_Link' })).toBe('Notifications')
    expect(getNavLabelText({ testId: 'AppTabBar_DirectMessage_Link', href: '/i/chat' })).toBe(
      'Chat',
    )
    expect(getNavLabelText({ testId: 'AppTabBar_DirectMessage_Link', href: '/messages' })).toBe(
      'Messages',
    )
    expect(getNavLabelText({ testId: 'AppTabBar_Profile_Link' })).toBe('Profile')
    expect(getNavLabelText({ testId: 'AppTabBar_More_Menu' })).toBe('More')
  })

  test('resolves fallback routes by href', () => {
    expect(getNavLabelText({ href: 'https://x.com/i/bookmarks' })).toBe('Bookmarks')
    expect(getNavLabelText({ href: 'https://x.com/i/communities' })).toBe('Communities')
    expect(getNavLabelText({ href: 'https://x.com/i/grok' })).toBe('Grok')
    expect(getNavLabelText({ href: 'https://x.com/i/history' })).toBe('History')
  })

  test('deduplication logic reuses existing container instead of duplicating', () => {
    const item = {
      existingContainer: { textContent: 'Home' },
      nativeLabel: null,
    }

    function syncLabel(target) {
      if (target.nativeLabel) {
        target.existingContainer = null
        return 'removed_extension_container'
      }
      if (target.existingContainer) {
        target.existingContainer.textContent = 'Home'
        return 'updated_existing'
      }
      target.existingContainer = { textContent: 'Home' }
      return 'created_new'
    }

    // First pass updates existing container
    expect(syncLabel(item)).toBe('updated_existing')
    expect(item.existingContainer.textContent).toBe('Home')

    // If native label appears, extension container is removed
    item.nativeLabel = { textContent: 'Home' }
    expect(syncLabel(item)).toBe('removed_extension_container')
    expect(item.existingContainer).toBeNull()
  })
})

describe('Caption expansion idempotence markers', () => {
  test('does not click Show more buttons repeatedly', () => {
    const button = {
      dataset: {},
      clickCount: 0,
      click() {
        this.clickCount++
      },
    }

    function processButton(btn) {
      if (!btn.dataset.cpftClicked) {
        btn.dataset.cpftClicked = 'true'
        btn.click()
        return true
      }
      return false
    }

    expect(processButton(button)).toBe(true)
    expect(button.clickCount).toBe(1)
    expect(button.dataset.cpftClicked).toBe('true')

    // Second invocation is idempotent
    expect(processButton(button)).toBe(false)
    expect(button.clickCount).toBe(1)
  })

  test('does not unclamped quote texts repeatedly', () => {
    const quoteText = {
      dataset: {},
      classes: [],
      classList: {
        add(cls) {
          quoteText.classes.push(cls)
        },
      },
    }

    function processQuote(el) {
      if (!el.dataset.cpftUnclamped) {
        el.dataset.cpftUnclamped = 'true'
        el.classList.add('cpft-unclamped-quote-text')
        return true
      }
      return false
    }

    expect(processQuote(quoteText)).toBe(true)
    expect(quoteText.dataset.cpftUnclamped).toBe('true')
    expect(quoteText.classes).toEqual(['cpft-unclamped-quote-text'])

    // Second invocation is idempotent
    expect(processQuote(quoteText)).toBe(false)
    expect(quoteText.classes.length).toBe(1)
  })
})

describe('Collapsible search focus/blur state transitions', () => {
  test('adds and removes SearchExpanded class based on focus targets', () => {
    const form = {
      classes: new Set(),
      classList: {
        add(c) {
          form.classes.add(c)
        },
        remove(c) {
          form.classes.delete(c)
        },
        contains(c) {
          return form.classes.has(c)
        },
      },
    }

    function handleFocusIn() {
      form.classList.add('SearchExpanded')
    }

    function handleFocusOut(relatedTargetInside) {
      if (!relatedTargetInside) {
        form.classList.remove('SearchExpanded')
      }
    }

    handleFocusIn()
    expect(form.classList.contains('SearchExpanded')).toBe(true)

    // Focus shifting within the search form keeps SearchExpanded
    handleFocusOut(true)
    expect(form.classList.contains('SearchExpanded')).toBe(true)

    // Focus shifting outside removes SearchExpanded
    handleFocusOut(false)
    expect(form.classList.contains('SearchExpanded')).toBe(false)
  })
})

describe('Universal profile search button duplicate prevention', () => {
  test('reuses existing search button in header inner container', () => {
    const headerInner = {
      children: [],
      querySelector(sel) {
        if (sel === '.cpft_universal_search_action') {
          return this.children.find((c) => c.className === 'cpft_universal_search_action') || null
        }
        return null
      },
      appendChild(node) {
        this.children.push(node)
      },
    }

    function ensureSearchButton() {
      let existing = headerInner.querySelector('.cpft_universal_search_action')
      if (!existing) {
        existing = { className: 'cpft_universal_search_action', id: 'search-btn-1' }
        headerInner.appendChild(existing)
        return 'created'
      }
      return 'reused'
    }

    expect(ensureSearchButton()).toBe('created')
    expect(headerInner.children.length).toBe(1)

    // Subsequent runs reuse existing element and never create a duplicate
    expect(ensureSearchButton()).toBe('reused')
    expect(headerInner.children.length).toBe(1)
  })
})
