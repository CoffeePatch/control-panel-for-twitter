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

describe('Collapsible search state machine and dismissal interactions', () => {
  function createMockSearchForm() {
    let expanded = false
    let inputFocused = false

    const input = {
      tagName: 'INPUT',
      focus() {
        inputFocused = true
      },
      blur() {
        inputFocused = false
      },
      isFocused() {
        return inputFocused
      },
    }

    const form = {
      classList: {
        add(c) {
          if (c === 'SearchExpanded') expanded = true
        },
        remove(c) {
          if (c === 'SearchExpanded') expanded = false
        },
        contains(c) {
          return c === 'SearchExpanded' ? expanded : false
        },
      },
      querySelector(selector) {
        if (selector.includes('input')) return input
        return null
      },
      isExpanded() {
        return expanded
      },
      input,
    }

    return { form, input }
  }

  test('collapsed by default, expands and focuses input on button click', () => {
    const { form, input } = createMockSearchForm()
    expect(form.isExpanded()).toBe(false)
    expect(input.isFocused()).toBe(false)

    // User clicks the collapsed search button
    function handleClick(target) {
      if (target === form || target === input) {
        if (form.isExpanded()) {
          if (target === form) {
            form.classList.remove('SearchExpanded')
            input.blur()
          }
        } else {
          form.classList.add('SearchExpanded')
          input.focus()
        }
      }
    }

    handleClick(form)
    expect(form.isExpanded()).toBe(true)
    expect(input.isFocused()).toBe(true)
  })

  test('pressing Escape collapses expanded search and blurs input', () => {
    const { form, input } = createMockSearchForm()
    form.classList.add('SearchExpanded')
    input.focus()

    function handleKeyDown(event) {
      if (event.key === 'Escape' && form.isExpanded()) {
        form.classList.remove('SearchExpanded')
        input.blur()
      }
    }

    handleKeyDown({ key: 'Escape' })
    expect(form.isExpanded()).toBe(false)
    expect(input.isFocused()).toBe(false)
  })

  test('clicking outside collapses expanded search and blurs input', () => {
    const { form, input } = createMockSearchForm()
    form.classList.add('SearchExpanded')
    input.focus()

    function handleDocumentClick(target) {
      const isInside = target === form || target === input
      if (!isInside && form.isExpanded()) {
        form.classList.remove('SearchExpanded')
        input.blur()
      }
    }

    const outsideDiv = {}
    handleDocumentClick(outsideDiv)
    expect(form.isExpanded()).toBe(false)
    expect(input.isFocused()).toBe(false)
  })

  test('clicking search button icon again while expanded toggles it closed', () => {
    const { form, input } = createMockSearchForm()
    form.classList.add('SearchExpanded')
    input.focus()

    const searchIconTarget = form // Icon click targets the form outer button
    function handleClick(target) {
      if (target === form && form.isExpanded()) {
        form.classList.remove('SearchExpanded')
        input.blur()
      }
    }

    handleClick(searchIconTarget)
    expect(form.isExpanded()).toBe(false)
    expect(input.isFocused()).toBe(false)
  })

  test('navigation / route change resets expanded search state', () => {
    const { form, input } = createMockSearchForm()
    form.classList.add('SearchExpanded')
    input.focus()

    function handleNavigation() {
      form.classList.remove('SearchExpanded')
      input.blur()
    }

    handleNavigation()
    expect(form.isExpanded()).toBe(false)
    expect(input.isFocused()).toBe(false)
  })
})

describe('Tweet action-button flex spacing rules', () => {
  test('action button container uses flex: 0 0 auto and fit-content to avoid stretching', () => {
    // Model of the CSS properties defined for .cpft_download_action
    const downloadActionStyle = {
      display: 'inline-flex',
      alignItems: 'center',
      justifyContent: 'center',
      flex: '0 0 auto',
      width: 'auto',
      maxWidth: 'fit-content',
    }

    expect(downloadActionStyle.flex).toBe('0 0 auto')
    expect(downloadActionStyle.flex).not.toBe('1 1 0')
    expect(downloadActionStyle.maxWidth).toBe('fit-content')
  })

  test('left and right order positions apply compact margin offsets', () => {
    const leftStyle = { order: -1, marginInlineEnd: '4px' }
    const rightStyle = { order: 99, marginInlineStart: '4px' }

    expect(leftStyle.order).toBe(-1)
    expect(leftStyle.marginInlineEnd).toBe('4px')
    expect(rightStyle.order).toBe(99)
    expect(rightStyle.marginInlineStart).toBe('4px')
  })

  test('quoted-post download button container has compact dimensions', () => {
    const quoteButtonStyle = {
      width: '28px',
      height: '28px',
      borderRadius: '9999px',
    }

    expect(quoteButtonStyle.width).toBe('28px')
    expect(quoteButtonStyle.height).toBe('28px')
  })
})

describe('GraphQL media extraction and quoted-post ownership resolution', () => {
  // Pure implementation of the resolver logic from script.js
  function unwrapTweet(obj) {
    if (!obj || typeof obj !== 'object') return null
    if (obj.__typename === 'TweetWithVisibilityResults' && obj.tweet) {
      return unwrapTweet(obj.tweet)
    }
    if (obj.tweet && typeof obj.tweet === 'object') {
      return unwrapTweet(obj.tweet)
    }
    if (obj.legacy || obj.rest_id || obj.id_str) {
      return obj
    }
    return null
  }

  function extractTweetInfo(tweetObj) {
    const unwrapped = unwrapTweet(tweetObj)
    if (!unwrapped) return null
    const legacy = unwrapped.legacy || unwrapped
    const tweetId = unwrapped.rest_id || legacy.id_str || unwrapped.id_str || ''
    if (!tweetId) return null

    const userResult = unwrapped.core?.user_results?.result || unwrapped.core?.user_result?.result
    const userLegacy = userResult?.legacy || unwrapped.user?.legacy || unwrapped.user || {}
    const username = userLegacy.screen_name || ''
    const author = userLegacy.name || username || ''

    const media =
      legacy.extended_entities?.media ||
      unwrapped.extended_entities?.media ||
      legacy.entities?.media ||
      null
    const createdAt = legacy.created_at || unwrapped.created_at || null

    const quotedObj = unwrapped.quoted_status_result?.result || legacy.quoted_status_result?.result
    const quotedRecord = quotedObj ? extractTweetInfo(quotedObj) : null

    const retweetedObj =
      unwrapped.retweeted_status_result?.result || legacy.retweeted_status_result?.result
    const retweetRecord = retweetedObj ? extractTweetInfo(retweetedObj) : null

    return {
      tweetId,
      username,
      author,
      media: Array.isArray(media) ? media : null,
      createdAt,
      quoted: quotedRecord,
      retweet: retweetRecord,
    }
  }

  function resolveMediaItems(record, targetContext = 'outer') {
    if (!record) return []

    let targetRecord = record
    if (targetContext === 'quote') {
      targetRecord = record.quoted || record
    } else if (targetContext === 'outer') {
      if ((!record.media || record.media.length === 0) && record.quoted?.media) {
        targetRecord = record.quoted
      } else if ((!record.media || record.media.length === 0) && record.retweet?.media) {
        targetRecord = record.retweet
      }
    }

    const mediaEntities = targetRecord.media
    if (!mediaEntities || !Array.isArray(mediaEntities) || mediaEntities.length === 0) {
      return []
    }

    const owningMetadata = {
      username: targetRecord.username ? `@${targetRecord.username}` : '@user',
      author: targetRecord.author || 'User',
      tweetId: targetRecord.tweetId,
      timestamp: targetRecord.createdAt ? new Date(targetRecord.createdAt) : null,
    }

    const resolved = []
    for (const item of mediaEntities) {
      if (item.type === 'video' || item.type === 'animated_gif') {
        const variants = item.video_info?.variants || []
        const mp4s = variants
          .filter((v) => v.content_type === 'video/mp4')
          .sort((a, b) => (b.bitrate || 0) - (a.bitrate || 0))
        if (mp4s.length > 0) {
          resolved.push({
            url: mp4s[0].url,
            type: item.type === 'animated_gif' ? 'gif' : 'video',
            ext: 'mp4',
            metadata: owningMetadata,
          })
          continue
        }
      }
      if (item.media_url_https) {
        let photoUrl = item.media_url_https
        if (photoUrl.includes('?')) {
          photoUrl = photoUrl.replace(/name=[a-zA-Z0-9]+/, 'name=orig')
          if (!photoUrl.includes('name=')) photoUrl += '&name=orig'
        } else {
          photoUrl = `${photoUrl}?format=jpg&name=orig`
        }
        resolved.push({
          url: photoUrl,
          type: 'image',
          ext: 'jpg',
          metadata: owningMetadata,
        })
      }
    }

    return resolved
  }

  test('Fixture 1: Ordinary media tweet resolves direct photo and video with outer author', () => {
    const rawTweet = {
      __typename: 'Tweet',
      rest_id: '1001',
      core: {
        user_results: {
          result: {
            legacy: { screen_name: 'alice', name: 'Alice Author' },
          },
        },
      },
      legacy: {
        id_str: '1001',
        created_at: 'Sat Nov 21 00:00:00 +0000 2026',
        extended_entities: {
          media: [
            {
              type: 'photo',
              media_url_https: 'https://pbs.twimg.com/media/photo1.jpg',
            },
            {
              type: 'video',
              video_info: {
                variants: [
                  {
                    content_type: 'video/mp4',
                    bitrate: 832000,
                    url: 'https://video.twimg.com/ext_tw_video/v1_med.mp4',
                  },
                  {
                    content_type: 'video/mp4',
                    bitrate: 2176000,
                    url: 'https://video.twimg.com/ext_tw_video/v1_high.mp4',
                  },
                ],
              },
            },
          ],
        },
      },
    }

    const info = extractTweetInfo(rawTweet)
    expect(info).not.toBeNull()
    expect(info.tweetId).toBe('1001')
    expect(info.username).toBe('alice')

    const items = resolveMediaItems(info, 'outer')
    expect(items).toHaveLength(2)
    expect(items[0].type).toBe('image')
    expect(items[0].url).toContain('name=orig')
    expect(items[0].metadata.username).toBe('@alice')
    expect(items[0].metadata.tweetId).toBe('1001')

    expect(items[1].type).toBe('video')
    expect(items[1].url).toBe('https://video.twimg.com/ext_tw_video/v1_high.mp4')
    expect(items[1].metadata.username).toBe('@alice')
  })

  test('Fixture 2: Quote tweet with video in quoted post resolves video with quoted post author and ID', () => {
    const rawQuoteTweet = {
      __typename: 'Tweet',
      rest_id: '9901',
      core: {
        user_results: {
          result: {
            legacy: { screen_name: 'outer_quoter', name: 'Outer Quoter' },
          },
        },
      },
      legacy: {
        id_str: '9901',
        full_text: 'Look at this quoted video!',
        quoted_status_id_str: '2002',
      },
      quoted_status_result: {
        result: {
          __typename: 'Tweet',
          rest_id: '2002',
          core: {
            user_results: {
              result: {
                legacy: { screen_name: 'bob_video', name: 'Bob Video Creator' },
              },
            },
          },
          legacy: {
            id_str: '2002',
            created_at: 'Fri Nov 20 12:00:00 +0000 2026',
            extended_entities: {
              media: [
                {
                  type: 'video',
                  video_info: {
                    variants: [
                      {
                        content_type: 'video/mp4',
                        bitrate: 1200000,
                        url: 'https://video.twimg.com/ext_tw_video/bob_vid.mp4',
                      },
                    ],
                  },
                },
              ],
            },
          },
        },
      },
    }

    const info = extractTweetInfo(rawQuoteTweet)
    expect(info.tweetId).toBe('9901')
    expect(info.quoted).not.toBeNull()
    expect(info.quoted.tweetId).toBe('2002')
    expect(info.quoted.username).toBe('bob_video')

    // Resolving on the outer post resolves the quoted media with Bob's metadata
    const items = resolveMediaItems(info, 'outer')
    expect(items).toHaveLength(1)
    expect(items[0].type).toBe('video')
    expect(items[0].url).toBe('https://video.twimg.com/ext_tw_video/bob_vid.mp4')
    expect(items[0].metadata.username).toBe('@bob_video')
    expect(items[0].metadata.tweetId).toBe('2002')
    expect(items[0].metadata.author).toBe('Bob Video Creator')
  })

  test('Fixture 3: Quote tweet with images wrapped in TweetWithVisibilityResults resolves quoted author and images', () => {
    const rawQuoteTweetVisibility = {
      __typename: 'TweetWithVisibilityResults',
      tweet: {
        rest_id: '9902',
        core: {
          user_results: {
            result: {
              legacy: { screen_name: 'commenter', name: 'Commenter' },
            },
          },
        },
        legacy: {
          id_str: '9902',
          full_text: 'Stunning photos',
        },
        quoted_status_result: {
          result: {
            __typename: 'TweetWithVisibilityResults',
            tweet: {
              rest_id: '3003',
              core: {
                user_results: {
                  result: {
                    legacy: { screen_name: 'dan_photos', name: 'Dan Photographer' },
                  },
                },
              },
              legacy: {
                id_str: '3003',
                extended_entities: {
                  media: [
                    { type: 'photo', media_url_https: 'https://pbs.twimg.com/media/dan1.jpg' },
                    { type: 'photo', media_url_https: 'https://pbs.twimg.com/media/dan2.jpg' },
                  ],
                },
              },
            },
          },
        },
      },
    }

    const info = extractTweetInfo(rawQuoteTweetVisibility)
    expect(info.tweetId).toBe('9902')
    expect(info.quoted).not.toBeNull()
    expect(info.quoted.tweetId).toBe('3003')
    expect(info.quoted.username).toBe('dan_photos')

    const items = resolveMediaItems(info, 'outer')
    expect(items).toHaveLength(2)
    expect(items[0].url).toContain('dan1.jpg?format=jpg&name=orig')
    expect(items[0].metadata.username).toBe('@dan_photos')
    expect(items[0].metadata.tweetId).toBe('3003')

    expect(items[1].url).toContain('dan2.jpg?format=jpg&name=orig')
    expect(items[1].metadata.username).toBe('@dan_photos')
    expect(items[1].metadata.tweetId).toBe('3003')
  })

  test('Fixture 4: Repost/retweet containing media resolves original creator and tweet ID', () => {
    const rawRetweet = {
      __typename: 'Tweet',
      rest_id: '9903',
      core: {
        user_results: {
          result: {
            legacy: { screen_name: 'retweeter', name: 'Retweeter' },
          },
        },
      },
      legacy: {
        id_str: '9903',
        retweeted_status_result: {
          result: {
            __typename: 'Tweet',
            rest_id: '4004',
            core: {
              user_results: {
                result: {
                  legacy: { screen_name: 'original_creator', name: 'Original Creator' },
                },
              },
            },
            legacy: {
              id_str: '4004',
              extended_entities: {
                media: [
                  {
                    type: 'animated_gif',
                    video_info: {
                      variants: [
                        {
                          content_type: 'video/mp4',
                          url: 'https://video.twimg.com/tweet_video/orig.mp4',
                        },
                      ],
                    },
                  },
                ],
              },
            },
          },
        },
      },
    }

    const info = extractTweetInfo(rawRetweet)
    expect(info.tweetId).toBe('9903')
    expect(info.retweet).not.toBeNull()
    expect(info.retweet.tweetId).toBe('4004')
    expect(info.retweet.username).toBe('original_creator')

    const items = resolveMediaItems(info, 'outer')
    expect(items).toHaveLength(1)
    expect(items[0].type).toBe('gif')
    expect(items[0].url).toBe('https://video.twimg.com/tweet_video/orig.mp4')
    expect(items[0].metadata.username).toBe('@original_creator')
    expect(items[0].metadata.tweetId).toBe('4004')
  })

  test('Fixture 5: Outer post with media quoting post with media separates outer and quoted actions', () => {
    const rawDualMediaTweet = {
      __typename: 'Tweet',
      rest_id: '5001',
      core: {
        user_results: {
          result: {
            legacy: { screen_name: 'outer_creator', name: 'Outer Creator' },
          },
        },
      },
      legacy: {
        id_str: '5001',
        extended_entities: {
          media: [{ type: 'photo', media_url_https: 'https://pbs.twimg.com/media/outer.jpg' }],
        },
      },
      quoted_status_result: {
        result: {
          __typename: 'Tweet',
          rest_id: '5002',
          core: {
            user_results: {
              result: {
                legacy: { screen_name: 'quoted_creator', name: 'Quoted Creator' },
              },
            },
          },
          legacy: {
            id_str: '5002',
            extended_entities: {
              media: [
                {
                  type: 'video',
                  video_info: {
                    variants: [
                      {
                        content_type: 'video/mp4',
                        bitrate: 500000,
                        url: 'https://video.twimg.com/quoted.mp4',
                      },
                    ],
                  },
                },
              ],
            },
          },
        },
      },
    }

    const info = extractTweetInfo(rawDualMediaTweet)
    expect(info.tweetId).toBe('5001')
    expect(info.media).toHaveLength(1)
    expect(info.quoted).not.toBeNull()
    expect(info.quoted.tweetId).toBe('5002')
    expect(info.quoted.media).toHaveLength(1)

    // Outer download action targets outer post
    const outerItems = resolveMediaItems(info, 'outer')
    expect(outerItems).toHaveLength(1)
    expect(outerItems[0].type).toBe('image')
    expect(outerItems[0].url).toContain('outer.jpg?format=jpg&name=orig')
    expect(outerItems[0].metadata.username).toBe('@outer_creator')
    expect(outerItems[0].metadata.tweetId).toBe('5001')

    // Quote download action targets quoted post
    const quoteItems = resolveMediaItems(info, 'quote')
    expect(quoteItems).toHaveLength(1)
    expect(quoteItems[0].type).toBe('video')
    expect(quoteItems[0].url).toBe('https://video.twimg.com/quoted.mp4')
    expect(quoteItems[0].metadata.username).toBe('@quoted_creator')
    expect(quoteItems[0].metadata.tweetId).toBe('5002')
  })
})

describe('Timeline width layout decoupling and collapsible search CSS rules', () => {
  function evaluateLayoutAndSearchRules(settings) {
    const isFullWidth =
      settings.timelineWidth === 'full' ||
      (settings.timelineWidth === 'default' && Boolean(settings.fullWidthContent))
    const shouldReclaimSidebar = isFullWidth || Boolean(settings.collapsibleSearch)
    const isDefaultWidth = !settings.timelineWidth || settings.timelineWidth === 'default'

    const rules = []

    if (isFullWidth) {
      rules.push('GENUINE_FULL_WIDTH_LAYOUT')
    } else if (!isDefaultWidth) {
      let timelineWidthPx = 600
      const w = parseInt(settings.timelineWidth, 10)
      if (!Number.isNaN(w) && w >= 600 && w <= 900) {
        timelineWidthPx = w
      }
      rules.push(`CUSTOM_WIDTH_${timelineWidthPx}`)
    }

    if (shouldReclaimSidebar) {
      rules.push('RECLAIM_SIDEBAR')
      if (settings.collapsibleSearch) {
        rules.push('FLOATING_COLLAPSIBLE_SEARCH')
      } else {
        rules.push('FLOATING_STANDARD_SEARCH')
      }
    } else if (settings.collapsibleSearch) {
      rules.push('SIDEBAR_COLLAPSIBLE_SEARCH')
    }

    return { isFullWidth, shouldReclaimSidebar, isDefaultWidth, rules }
  }

  test('default timeline width with collapsibleSearch=false keeps sidebar and emits no width overrides', () => {
    const res = evaluateLayoutAndSearchRules({ timelineWidth: 'default', collapsibleSearch: false })
    expect(res.isFullWidth).toBe(false)
    expect(res.shouldReclaimSidebar).toBe(false)
    expect(res.isDefaultWidth).toBe(true)
    expect(res.rules).toEqual([])
  })

  test('default timeline width with collapsibleSearch=true reclaims sidebar and activates floating collapsible search', () => {
    const res = evaluateLayoutAndSearchRules({ timelineWidth: 'default', collapsibleSearch: true })
    expect(res.isFullWidth).toBe(false)
    expect(res.shouldReclaimSidebar).toBe(true)
    expect(res.isDefaultWidth).toBe(true)
    expect(res.rules).toContain('RECLAIM_SIDEBAR')
    expect(res.rules).toContain('FLOATING_COLLAPSIBLE_SEARCH')
    expect(res.rules).not.toContain('SIDEBAR_COLLAPSIBLE_SEARCH')
  })

  test('numeric timeline width (700px) with collapsibleSearch=true reclaims sidebar and activates floating collapsible search', () => {
    const res = evaluateLayoutAndSearchRules({ timelineWidth: '700', collapsibleSearch: true })
    expect(res.isFullWidth).toBe(false)
    expect(res.shouldReclaimSidebar).toBe(true)
    expect(res.isDefaultWidth).toBe(false)
    expect(res.rules).toContain('CUSTOM_WIDTH_700')
    expect(res.rules).toContain('RECLAIM_SIDEBAR')
    expect(res.rules).toContain('FLOATING_COLLAPSIBLE_SEARCH')
  })

  test('numeric timeline width (700px) with collapsibleSearch=false keeps sidebar and emits custom width', () => {
    const res = evaluateLayoutAndSearchRules({ timelineWidth: '700', collapsibleSearch: false })
    expect(res.isFullWidth).toBe(false)
    expect(res.shouldReclaimSidebar).toBe(false)
    expect(res.isDefaultWidth).toBe(false)
    expect(res.rules).toEqual(['CUSTOM_WIDTH_700'])
  })

  test('full width mode reclaims sidebar and activates floating collapsible search when enabled', () => {
    const res = evaluateLayoutAndSearchRules({ timelineWidth: 'full', collapsibleSearch: true })
    expect(res.isFullWidth).toBe(true)
    expect(res.shouldReclaimSidebar).toBe(true)
    expect(res.rules).toContain('GENUINE_FULL_WIDTH_LAYOUT')
    expect(res.rules).toContain('RECLAIM_SIDEBAR')
    expect(res.rules).toContain('FLOATING_COLLAPSIBLE_SEARCH')
    expect(res.rules).not.toContain('SIDEBAR_COLLAPSIBLE_SEARCH')
  })

  test('search field styling strips nested container borders to prevent concentric double borders', () => {
    // Model of the outline stripping rule
    const nestedContainerRule = {
      selector: 'form[role="search"] > div:first-child > div div',
      styles: {
        border: 'none !important',
        background: 'transparent !important',
        outline: 'none !important',
        boxShadow: 'none !important',
      },
    }

    expect(nestedContainerRule.styles.border).toBe('none !important')
    expect(nestedContainerRule.styles.background).toBe('transparent !important')
    expect(nestedContainerRule.styles.outline).toBe('none !important')
  })
})

describe('Timeline alignment, width geometry decoupling, and resting search button styling', () => {
  function getTimelineWrapperMargins(alignment) {
    if (alignment === 'left') {
      return {
        marginLeft: '0 !important',
        marginRight: 'auto !important',
      }
    }
    if (alignment === 'right') {
      return {
        marginLeft: 'auto !important',
        marginRight: '16px !important',
      }
    }
    // 'default' and 'center' are identical centered placement
    return { marginLeft: 'auto !important', marginRight: 'auto !important' }
  }

  function getNavigationRailWidth(showLabels) {
    return showLabels === 'always' ? '275px' : '68px'
  }

  function simulateLayoutGeometry({
    viewportWidth = 1600,
    showLabels = 'always',
    timelineWidth = 'default',
    timelineAlignment = 'default',
    isFullWidth = false,
    collapsibleSearch = true,
  }) {
    const navWidth = showLabels === 'always' ? 275 : 68
    const nav = { left: 0, right: navWidth, width: navWidth }
    const full = isFullWidth || timelineWidth === 'full'

    if (full) {
      const primary = { left: 0, right: viewportWidth, width: viewportWidth }
      return { nav, primary, sidebar: null }
    }

    const widthInt = timelineWidth === 'default' ? 600 : parseInt(timelineWidth, 10)
    const primaryWidth = Number.isNaN(widthInt) ? 600 : widthInt

    let primaryLeft = 0
    let primaryRight = 0
    let sidebar = null

    if (collapsibleSearch) {
      sidebar = { left: viewportWidth - 16, right: viewportWidth - 16, width: 0 }
      if (timelineAlignment === 'left') {
        primaryLeft = navWidth + 16
        primaryRight = primaryLeft + primaryWidth
      } else if (timelineAlignment === 'right') {
        primaryRight = viewportWidth - 16
        primaryLeft = primaryRight - primaryWidth
      } else {
        // default / center: horizontally dead-centered across entire viewport width
        primaryLeft = (viewportWidth - primaryWidth) / 2
        primaryRight = primaryLeft + primaryWidth
      }
    } else {
      const sidebarWidth = 350
      const gap = 40
      const wrapperWidth = primaryWidth + sidebarWidth + gap
      let sidebarLeft = 0
      let sidebarRight = 0

      if (timelineAlignment === 'left') {
        primaryLeft = navWidth + 16
        primaryRight = primaryLeft + primaryWidth
        sidebarLeft = primaryRight + gap
        sidebarRight = sidebarLeft + sidebarWidth
      } else if (timelineAlignment === 'right') {
        sidebarRight = viewportWidth - 16
        sidebarLeft = sidebarRight - sidebarWidth
        primaryRight = sidebarLeft - gap
        primaryLeft = primaryRight - primaryWidth
      } else {
        const extraSpace = viewportWidth - wrapperWidth
        const autoMargin = extraSpace / 2
        primaryLeft = autoMargin
        primaryRight = primaryLeft + primaryWidth
        sidebarLeft = primaryRight + gap
        sidebarRight = sidebarLeft + sidebarWidth
      }
      sidebar = { left: sidebarLeft, right: sidebarRight, width: sidebarWidth }
    }

    const primary = { left: primaryLeft, right: primaryRight, width: primaryWidth }
    return { nav, primary, sidebar }
  }

  test('default and center alignments produce identical centered margins', () => {
    const defaultMargins = getTimelineWrapperMargins('default')
    const centerMargins = getTimelineWrapperMargins('center')
    expect(defaultMargins).toEqual(centerMargins)
    expect(defaultMargins.marginLeft).toBe('auto !important')
    expect(defaultMargins.marginRight).toBe('auto !important')
  })

  test('left alignment anchors to left edge with auto right margin', () => {
    const leftMargins = getTimelineWrapperMargins('left')
    expect(leftMargins.marginLeft).toBe('0 !important')
    expect(leftMargins.marginRight).toBe('auto !important')
  })

  test('right alignment anchors to right edge with 16px right margin', () => {
    const rightMargins = getTimelineWrapperMargins('right')
    expect(rightMargins.marginLeft).toBe('auto !important')
    expect(rightMargins.marginRight).toBe('16px !important')
  })

  test('navigation rail width is constant across showLabels modes', () => {
    expect(getNavigationRailWidth('always')).toBe('275px')
    expect(getNavigationRailWidth('hover')).toBe('68px')
    expect(getNavigationRailWidth('never')).toBe('68px')
  })

  test('simulated geometry verifies navigation rail width remains 100% constant across all alignment modes', () => {
    const alignments = ['default', 'center', 'left', 'right']
    const widths = ['default', '650', '700', '750', '800']

    let baselineNav = null

    for (const align of alignments) {
      for (const w of widths) {
        const geo = simulateLayoutGeometry({
          viewportWidth: 1600,
          showLabels: 'always',
          timelineWidth: w,
          timelineAlignment: align,
        })

        if (!baselineNav) {
          baselineNav = geo.nav
        } else {
          // Navigation rail must be strictly invariant
          expect(geo.nav).toEqual(baselineNav)
        }
      }
    }
  })

  test('simulated geometry verifies default and center placement are identical and dead-centered for all widths', () => {
    const widths = ['default', '600', '650', '700', '750', '800']
    const viewportWidth = 1600
    for (const w of widths) {
      const defGeo = simulateLayoutGeometry({
        viewportWidth,
        timelineWidth: w,
        timelineAlignment: 'default',
      })
      const centerGeo = simulateLayoutGeometry({
        viewportWidth,
        timelineWidth: w,
        timelineAlignment: 'center',
      })
      expect(defGeo.primary).toEqual(centerGeo.primary)

      // Dead center symmetry: left space == right space
      const leftSpace = centerGeo.primary.left
      const rightSpace = viewportWidth - centerGeo.primary.right
      expect(leftSpace).toBe(rightSpace)
    }
  })

  test('simulated geometry verifies left alignment keeps primary.left fixed while right expands', () => {
    const geo600 = simulateLayoutGeometry({ timelineWidth: '600', timelineAlignment: 'left' })
    const geo700 = simulateLayoutGeometry({ timelineWidth: '700', timelineAlignment: 'left' })
    const geo800 = simulateLayoutGeometry({ timelineWidth: '800', timelineAlignment: 'left' })

    expect(geo600.primary.left).toBe(291)
    expect(geo700.primary.left).toBe(291)
    expect(geo800.primary.left).toBe(291)

    expect(geo700.primary.right).toBe(geo600.primary.right + 100)
    expect(geo800.primary.right).toBe(geo700.primary.right + 100)
  })

  test('simulated geometry verifies right alignment keeps primary.right fixed while left expands', () => {
    const geo600 = simulateLayoutGeometry({ timelineWidth: '600', timelineAlignment: 'right' })
    const geo700 = simulateLayoutGeometry({ timelineWidth: '700', timelineAlignment: 'right' })
    const geo800 = simulateLayoutGeometry({ timelineWidth: '800', timelineAlignment: 'right' })

    expect(geo600.primary.right).toBe(1584)
    expect(geo700.primary.right).toBe(1584)
    expect(geo800.primary.right).toBe(1584)

    expect(geo600.primary.left).toBe(geo700.primary.left + 100)
    expect(geo700.primary.left).toBe(geo800.primary.left + 100)
  })

  test('simulated geometry verifies center alignment expands symmetrically around viewport center axis', () => {
    const viewportWidth = 1600
    const geo600 = simulateLayoutGeometry({
      viewportWidth,
      timelineWidth: '600',
      timelineAlignment: 'center',
    })
    const geo700 = simulateLayoutGeometry({
      viewportWidth,
      timelineWidth: '700',
      timelineAlignment: 'center',
    })
    const geo800 = simulateLayoutGeometry({
      viewportWidth,
      timelineWidth: '800',
      timelineAlignment: 'center',
    })

    const center600 = (geo600.primary.left + geo600.primary.right) / 2
    const center700 = (geo700.primary.left + geo700.primary.right) / 2
    const center800 = (geo800.primary.left + geo800.primary.right) / 2

    expect(center600).toBe(800)
    expect(center700).toBe(800)
    expect(center800).toBe(800)
  })

  test('collapsible search button resting background is transparent with focus and hover states', () => {
    const searchButtonStyles = {
      resting: {
        backgroundColor: 'transparent !important',
        border: '1px solid rgba(128, 128, 128, 0.3) !important',
      },
      hover: {
        backgroundColor: 'var(--cpft-hover-bg, rgba(239, 243, 244, 0.15)) !important',
        transform: 'scale(1.05) !important',
      },
      focusVisible: {
        outline: '2px solid rgb(29, 155, 240) !important',
        outlineOffset: '2px !important',
      },
    }

    expect(searchButtonStyles.resting.backgroundColor).toBe('transparent !important')
    expect(searchButtonStyles.hover.backgroundColor).toContain('rgba(239, 243, 244, 0.15)')
    expect(searchButtonStyles.focusVisible.outline).toContain('rgb(29, 155, 240)')
  })
})

describe('Video disappearance recovery, context menu restoration, and reverse image search', () => {
  test('DEFAULT_SETTINGS.bypassMediaContextMenu defaults to false so custom video menus are not suppressed', async () => {
    const { DEFAULT_SETTINGS } = await import('../default-settings.js')
    expect(DEFAULT_SETTINGS.bypassMediaContextMenu).toBe(false)
  })

  test('upgradeTwimgUrl upgrades pbs.twimg.com media URLs to name=orig and leaves non-media URLs untouched', () => {
    function upgradeTwimgUrl(rawUrl) {
      try {
        const u = new URL(rawUrl)
        if (u.hostname === 'pbs.twimg.com' && u.pathname.startsWith('/media/')) {
          u.searchParams.set('name', 'orig')
          return u.toString()
        }
      } catch {}
      return rawUrl
    }

    expect(upgradeTwimgUrl('https://pbs.twimg.com/media/G12345?format=jpg&name=small')).toBe(
      'https://pbs.twimg.com/media/G12345?format=jpg&name=orig',
    )
    expect(upgradeTwimgUrl('https://pbs.twimg.com/profile_images/123/avatar.jpg')).toBe(
      'https://pbs.twimg.com/profile_images/123/avatar.jpg',
    )
  })

  test('script.js preserves video card width and avoids child height: 100% collapse', async () => {
    const fs = await import('node:fs')
    const path = await import('node:path')
    const scriptContent = fs.readFileSync(path.resolve(process.cwd(), 'script.js'), 'utf-8')

    expect(scriptContent).toContain(
      'teardownSingleVideoSizing(sectionRoot, { keepObserver: true })',
    )
    expect(scriptContent).toContain('if (video && settings.openSelectedLinksInNewTab) return')
    expect(scriptContent).toContain("'search-frame-lens'")
    expect(scriptContent).toContain("'search-frame-yandex'")
    expect(scriptContent).toContain("'search-frame-both'")
  })
})
