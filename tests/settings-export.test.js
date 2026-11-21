import { expect, test } from 'vitest'

import { DEFAULT_SETTINGS } from '../default-settings.js'
import {
  createSettingsExport,
  SETTINGS_SCHEMA_VERSION,
  validateSettingsExport,
  validateSettingsJson,
} from '../schemas.js'

test.each(['4.99.0', '5.0.0'])('round-trips all settings exported by %s', (version) => {
  const exported = JSON.parse(JSON.stringify(createSettingsExport(DEFAULT_SETTINGS, version)))

  expect(exported.schemaVersion).toBe(SETTINGS_SCHEMA_VERSION)
  expect(exported.version).toBe(version)
  expect(validateSettingsExport(exported)).toEqual({
    settings: DEFAULT_SETTINGS,
    invalid: [],
    unknown: [],
  })
})

test.each(['4.99.1', '5.1.0', '99.0.0', undefined])(
  'validates using the schema version independently of extension version %s',
  (version) => {
    const result = validateSettingsExport({
      extensionId: 'control-panel-for-twitter',
      schemaVersion: 1,
      version,
      settings: { hideGrok: false, customTheme: '#abcdef' },
    })

    expect(result).toEqual({
      settings: { hideGrok: false, customTheme: '#abcdef' },
      invalid: [],
      unknown: [],
    })
  },
)

test.each([undefined, null, '1', 0, -1, 1.5, true, {}, [], Number.MAX_SAFE_INTEGER + 1])(
  'rejects missing or invalid schema version %j',
  (schemaVersion) => {
    expect(
      validateSettingsExport({
        extensionId: 'control-panel-for-twitter',
        schemaVersion,
        settings: { hideGrok: true },
      }),
    ).toEqual({
      settings: {},
      invalid: [],
      unknown: [],
      error: 'invalidSettingsSchemaVersion',
    })
  },
)

test('warns about a newer schema while importing recognised, valid settings', () => {
  expect(
    validateSettingsExport({
      extensionId: 'control-panel-for-twitter',
      schemaVersion: SETTINGS_SCHEMA_VERSION + 1,
      settings: { hideGrok: false, hideAdsNav: 'yes', futureFlag: true },
    }),
  ).toEqual({
    settings: { hideGrok: false },
    invalid: ['hideAdsNav'],
    unknown: ['futureFlag'],
    warning: 'newerSettingsSchemaVersion',
  })
})

test('reports invalid values and unknown new flags while importing compatible settings', () => {
  expect(
    validateSettingsExport({
      extensionId: 'control-panel-for-twitter',
      schemaVersion: 1,
      settings: { hideGrok: false, hideAdsNav: 'yes', futureFlag: true },
    }),
  ).toEqual({
    settings: { hideGrok: false },
    invalid: ['hideAdsNav'],
    unknown: ['futureFlag'],
  })
})

test.each([null, [], true, {}, { settings: [] }, { settings: null }])(
  'rejects an invalid export envelope %j',
  (input) => {
    expect(validateSettingsExport(input).error).toBe('noSettingsObject')
  },
)

test('rejects an unversioned debugging export', () => {
  expect(validateSettingsExport({ version: '4.998.0', settings: { hideGrok: true } }).error).toBe(
    'invalidSettingsSchemaVersion',
  )
})

test('converts and validates legacy v4 TweetEnhc Settings backup with supported settings', () => {
  const legacyBackup = {
    format: 'TweetEnhc Settings',
    version: 1,
    exportedAt: '2026-11-16T04:00:00.000Z',
    settings: {
      alwaysUseLatestTweets: false,
      twitterBlueChecks: 'dim',
      replaceLogo: false,
      hideGrokNav: false,
      hideForYouTimeline: false,
      tweetTranslation: 'auto',
      videoLayoutDiagnostics: true,
      downloadMedia: true,
      downloadVideoQuality: 'highest',
      downloadIconPosition: 'left',
      downloadFilenameFormat: '{yyyy}-{mm}-{dd}-{username}-{tweet_id}',
      downloadSubfolder: 'Twitter',
    },
  }

  const result = validateSettingsJson(JSON.stringify(legacyBackup))
  expect(result.issues).toEqual([])
  expect(result.settings).not.toBeNull()
  expect(result.settings?.defaultToFollowing).toBe(false)
  expect(result.settings?.premiumBlueChecks).toBe('replace')
  expect(result.settings?.revertXBranding).toBe(false)
  expect(result.settings?.hideGrok).toBe(false)
  expect(result.settings?.hideForYouTimeline).toBe(false)
  expect(result.settings?.tweetTranslation).toBe('auto')
  expect(result.settings?.videoLayoutDiagnostics).toBe(true)
  expect(result.settings?.downloadMedia).toBe(true)
  expect(result.settings?.downloadVideoQuality).toBe('highest')
  expect(result.settings?.downloadIconPosition).toBe('left')
  expect(result.settings?.downloadFilenameFormat).toBe('{yyyy}-{mm}-{dd}-{username}-{tweet_id}')
  expect(result.settings?.downloadSubfolder).toBe('Twitter')
  expect(result.settings?.cleanTweetLinks).toBe(DEFAULT_SETTINGS.cleanTweetLinks)
})

test('restores legacy backup with retired v4 settings and reports warning', () => {
  const legacyBackup = {
    format: 'TweetEnhc Settings',
    version: 1,
    exportedAt: '2026-11-16T04:00:00.000Z',
    settings: {
      alwaysUseLatestTweets: false,
      autoExpandCaptions: true,
      timelineAlignment: 'center',
      showLabels: 'always',
      openSelectedLinksInNewTab: true,
      mediaView: 'grid',
      restoreTweetSource: true,
    },
  }

  const result = validateSettingsJson(JSON.stringify(legacyBackup))
  expect(result.settings).not.toBeNull()
  expect(result.settings?.defaultToFollowing).toBe(false)
  expect(result.settings?.mediaView).toBe('grid')
  expect(result.settings?.revertMediaCarousel).toBe(true)
  expect(result.settings?.autoExpandCaptions).toBe(true)
  expect(result.settings?.timelineAlignment).toBe('center')
  expect(result.settings?.showLabels).toBe('always')
  expect(result.settings?.openSelectedLinksInNewTab).toBe(true)
  expect(result.issues).toEqual([
    {
      code: 'retiredSettings',
      detail: 'restoreTweetSource',
    },
  ])
})

test('rejects legacy backup with genuinely unknown settings', () => {
  const legacyBackup = {
    format: 'TweetEnhc Settings',
    version: 1,
    exportedAt: '2026-11-16T04:00:00.000Z',
    settings: {
      alwaysUseLatestTweets: false,
      unknownFutureFlag: true,
    },
  }

  const result = validateSettingsJson(JSON.stringify(legacyBackup))
  expect(result.settings).toBeNull()
  expect(result.issues).toEqual([
    {
      code: 'unknownSettings',
      detail: 'unknownFutureFlag',
    },
  ])
})

test('restores legacy backup containing restored custom settings and only reports genuinely retired settings', () => {
  const legacyBackup = {
    format: 'TweetEnhc Settings',
    version: 1,
    exportedAt: '2026-11-16T04:00:00.000Z',
    settings: {
      hideForYouTimeline: false,
      autoExpandCaptions: true,
      timelineAlignment: 'center',
      showLabels: 'always',
      openSelectedLinksInNewTab: true,
      removeTimelineBorders: true,
      removeTweetBorders: true,
      hideStickyHeader: true,
      centerNavigation: true,
      collapsibleSearch: true,
      restoreTweetSource: true,
      tweakNewLayout: true,
      hideToggleNavigation: true,
    },
  }

  const result = validateSettingsJson(JSON.stringify(legacyBackup))
  expect(result.settings).not.toBeNull()
  expect(result.settings?.hideForYouTimeline).toBe(false)
  expect(result.settings?.autoExpandCaptions).toBe(true)
  expect(result.settings?.timelineAlignment).toBe('center')
  expect(result.settings?.showLabels).toBe('always')
  expect(result.settings?.openSelectedLinksInNewTab).toBe(true)
  expect(result.settings?.removeTimelineBorders).toBe(true)
  expect(result.settings?.removeTweetBorders).toBe(true)
  expect(result.settings?.hideStickyHeader).toBe(true)
  expect(result.settings?.centerNavigation).toBe(true)
  expect(result.settings?.collapsibleSearch).toBe(true)
  expect(result.issues).toEqual([
    {
      code: 'retiredSettings',
      detail: 'restoreTweetSource, tweakNewLayout, hideToggleNavigation',
    },
  ])
})

test('converts and validates legacy raw JSON settings', () => {
  const rawSettings = {
    hideForYouTimeline: false,
    retweets: 'separate',
    cleanTweetLinks: true,
    tweetTranslation: 'manual',
    alwaysUseLatestTweets: true,
  }

  const result = validateSettingsJson(JSON.stringify(rawSettings))
  expect(result.issues).toEqual([])
  expect(result.settings).not.toBeNull()
  expect(result.settings?.defaultToFollowing).toBe(true)
  expect(result.settings?.hideForYouTimeline).toBe(false)
  expect(result.settings?.retweets).toBe('separate')
})

test('rejects legacy backup with invalid setting value', () => {
  const legacyBackup = {
    format: 'TweetEnhc Settings',
    version: 1,
    settings: {
      hideForYouTimeline: 'not-a-boolean',
      darkModeTheme: 'invalidTheme',
    },
  }

  const result = validateSettingsJson(JSON.stringify(legacyBackup))
  expect(result.settings).toBeNull()
  expect(result.issues).toEqual([
    {
      code: 'invalidSettings',
      detail: 'darkModeTheme, hideForYouTimeline',
    },
  ])
})

test.each([
  ['default', false],
  ['grid', true],
  ['full', true],
])(
  'mediaView=%s synchronizes revertMediaCarousel=%s across schema conversions',
  (mediaView, expectedRevert) => {
    const payload = {
      format: 'TweetEnhc Settings',
      version: 1,
      settings: {
        mediaView,
        downloadFilenameFormat: '{yyyy}-{username}-{tweet_id}',
        downloadSubfolder: 'CustomFolder',
      },
    }
    const result = validateSettingsJson(JSON.stringify(payload))
    expect(result.issues).toEqual([])
    expect(result.settings).not.toBeNull()
    expect(result.settings?.mediaView).toBe(mediaView)
    expect(result.settings?.revertMediaCarousel).toBe(expectedRevert)
    expect(result.settings?.downloadFilenameFormat).toBe('{yyyy}-{username}-{tweet_id}')
    expect(result.settings?.downloadSubfolder).toBe('CustomFolder')
  },
)

test.each([
  ['default', false],
  ['650', false],
  ['700', false],
  ['750', false],
  ['800', false],
  ['full', true],
])('normalizes timelineWidth=%s to fullWidthContent=%s', (timelineWidth, expectedFull) => {
  const payload = {
    format: 'TweetEnhc Settings',
    version: 1,
    settings: {
      timelineWidth,
    },
  }
  const result = validateSettingsJson(JSON.stringify(payload))
  expect(result.issues).toEqual([])
  expect(result.settings?.timelineWidth).toBe(timelineWidth)
  expect(result.settings?.fullWidthContent).toBe(expectedFull)
})

test('numeric timelineWidth strictly overrides contradictory fullWidthContent: true', () => {
  const payload = {
    format: 'TweetEnhc Settings',
    version: 1,
    settings: {
      timelineWidth: '800',
      fullWidthContent: true,
    },
  }
  const result = validateSettingsJson(JSON.stringify(payload))
  expect(result.issues).toEqual([])
  expect(result.settings?.timelineWidth).toBe('800')
  expect(result.settings?.fullWidthContent).toBe(false)
})

test('timelineWidth: full strictly sets fullWidthContent: true even if contradictory false provided', () => {
  const payload = {
    format: 'TweetEnhc Settings',
    version: 1,
    settings: {
      timelineWidth: 'full',
      fullWidthContent: false,
    },
  }
  const result = validateSettingsJson(JSON.stringify(payload))
  expect(result.issues).toEqual([])
  expect(result.settings?.timelineWidth).toBe('full')
  expect(result.settings?.fullWidthContent).toBe(true)
})

test('promotes fullWidthContent: true to timelineWidth: full when width is default or omitted (v5-only backup)', () => {
  const v5Backup = {
    extensionId: 'control-panel-for-twitter',
    schemaVersion: 1,
    version: '5.0.0',
    settings: {
      fullWidthContent: true,
    },
  }
  const result = validateSettingsJson(JSON.stringify(v5Backup))
  expect(result.issues).toEqual([])
  expect(result.settings?.timelineWidth).toBe('full')
  expect(result.settings?.fullWidthContent).toBe(true)
})

test('defaults timelineWidth to default and fullWidthContent to false when both omitted', () => {
  const v5Backup = {
    extensionId: 'control-panel-for-twitter',
    schemaVersion: 1,
    version: '5.0.0',
    settings: {
      hideGrok: true,
    },
  }
  const result = validateSettingsJson(JSON.stringify(v5Backup))
  expect(result.issues).toEqual([])
  expect(result.settings?.timelineWidth).toBe('default')
  expect(result.settings?.fullWidthContent).toBe(false)
})

test('preserves fullWidthMedia when fullWidthContent is enabled', () => {
  const payload = {
    format: 'TweetEnhc Settings',
    version: 1,
    settings: {
      timelineWidth: 'full',
      fullWidthMedia: false,
    },
  }
  const result = validateSettingsJson(JSON.stringify(payload))
  expect(result.issues).toEqual([])
  expect(result.settings?.timelineWidth).toBe('full')
  expect(result.settings?.fullWidthContent).toBe(true)
  expect(result.settings?.fullWidthMedia).toBe(false)
})

test.each(['650', '700', '750', '800', 'full', 'default'])(
  'round-trips timelineWidth=%s through createSettingsExport and validateSettingsJson',
  (width) => {
    const isFull = width === 'full'
    const original = {
      ...DEFAULT_SETTINGS,
      timelineWidth: /** @type {import("../types").UserSettings["timelineWidth"]} */ (width),
      fullWidthContent: isFull,
    }
    const exported = createSettingsExport(original, '5.0.0')
    const result = validateSettingsJson(JSON.stringify(exported))
    expect(result.issues).toEqual([])
    expect(result.settings?.timelineWidth).toBe(width)
    expect(result.settings?.fullWidthContent).toBe(isFull)
  },
)
