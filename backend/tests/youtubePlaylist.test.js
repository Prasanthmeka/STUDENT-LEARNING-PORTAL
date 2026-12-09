const axios = require('axios');
const {
  extractPlaylistId,
  parseYtInitialData,
  extractVideosFromYtData,
  parseRssFeed,
  parseDurationTextToSeconds,
  fetchYoutubePlaylist
} = require('../utils/youtubePlaylist');

jest.mock('axios');

describe('youtubePlaylist utility', () => {
  afterEach(() => {
    jest.resetAllMocks();
  });

  test('extractPlaylistId parses playlist URLs, watch URLs, and raw IDs', () => {
    expect(
      extractPlaylistId('https://www.youtube.com/playlist?list=PLrAXtmErZgOeiKm4sgNOknGvNjby9efdf')
    ).toBe('PLrAXtmErZgOeiKm4sgNOknGvNjby9efdf');
    expect(
      extractPlaylistId('https://www.youtube.com/watch?v=dQw4w9WgXcQ&list=PL1234567890&index=2')
    ).toBe('PL1234567890');
    expect(extractPlaylistId('PLabcdefghij1234')).toBe('PLabcdefghij1234');
    expect(extractPlaylistId('https://www.youtube.com/watch?v=dQw4w9WgXcQ')).toBeNull();
    expect(extractPlaylistId('')).toBeNull();
  });

  test('parseDurationTextToSeconds parses mm:ss and hh:mm:ss', () => {
    expect(parseDurationTextToSeconds('12:30')).toBe(750);
    expect(parseDurationTextToSeconds('1:02:05')).toBe(3725);
    expect(parseDurationTextToSeconds('')).toBe(0);
  });

  test('parseYtInitialData extracts balanced JSON even with semicolons inside titles', () => {
    const mockJson = {
      metadata: { playlistMetadataRenderer: { title: 'Physics; Unit 1' } },
      contents: { items: [] }
    };
    const html = `<html><script>var ytInitialData = ${JSON.stringify(mockJson)};</script></html>`;
    expect(parseYtInitialData(html)).toEqual(mockJson);
  });

  test('extractVideosFromYtData extracts playable videos and skips deleted/private ones', () => {
    const ytData = {
      metadata: { playlistMetadataRenderer: { title: 'Algebra Basics' } },
      contents: {
        twoColumnBrowseResultsRenderer: {
          tabs: [
            {
              tabRenderer: {
                content: {
                  sectionListRenderer: {
                    contents: [
                      {
                        itemSectionRenderer: {
                          contents: [
                            {
                              playlistVideoListRenderer: {
                                contents: [
                                  {
                                    playlistVideoRenderer: {
                                      videoId: 'vid11111111',
                                      title: { runs: [{ text: 'Lesson 1: Linear Equations' }] },
                                      index: { simpleText: '1' },
                                      lengthSeconds: '600',
                                      lengthText: { simpleText: '10:00' },
                                      isPlayable: true,
                                      shortBylineText: { runs: [{ text: 'Math Academy' }] },
                                      thumbnail: { thumbnails: [{ url: 'https://i.ytimg.com/vi/vid11111111/hqdefault.jpg' }] }
                                    }
                                  },
                                  {
                                    playlistVideoRenderer: {
                                      videoId: 'vid22222222',
                                      title: { simpleText: '[Deleted video]' },
                                      index: { simpleText: '2' }
                                    }
                                  },
                                  {
                                    playlistVideoRenderer: {
                                      videoId: 'vid33333333',
                                      title: { runs: [{ text: 'Lesson 2: Quadratics' }] },
                                      index: { simpleText: '3' },
                                      lengthSeconds: '905',
                                      lengthText: { simpleText: '15:05' },
                                      isPlayable: true
                                    }
                                  }
                                ]
                              }
                            }
                          ]
                        }
                      }
                    ]
                  }
                }
              }
            }
          ]
        }
      }
    };

    const result = extractVideosFromYtData(ytData, 'PLTEST123456');
    expect(result.playlistTitle).toBe('Algebra Basics');
    expect(result.videos).toHaveLength(2);
    expect(result.videos[0]).toMatchObject({
      videoId: 'vid11111111',
      title: 'Lesson 1: Linear Equations',
      durationMinutes: 10,
      channelTitle: 'Math Academy'
    });
    expect(result.videos[1]).toMatchObject({
      videoId: 'vid33333333',
      title: 'Lesson 2: Quadratics',
      durationMinutes: 15
    });
  });

  test('fetchYoutubePlaylist handles continuation pagination and deduplication', async () => {
    const page1Data = {
      metadata: { playlistMetadataRenderer: { title: 'Full Chemistry Course' } },
      contents: {
        items: [
          {
            playlistVideoRenderer: {
              videoId: 'aaaaaaaaaaa',
              title: { runs: [{ text: 'Intro' }] },
              lengthSeconds: '300',
              isPlayable: true
            }
          },
          {
            continuationItemRenderer: {
              continuationEndpoint: {
                continuationCommand: { token: 'NEXT_TOKEN_1' }
              }
            }
          }
        ]
      }
    };

    const page2Data = {
      onResponseReceivedActions: [
        {
          playlistVideoRenderer: {
            videoId: 'aaaaaaaaaaa', // duplicate should be skipped
            title: { runs: [{ text: 'Intro' }] },
            lengthSeconds: '300',
            isPlayable: true
          }
        },
        {
          playlistVideoRenderer: {
            videoId: 'bbbbbbbbbbb',
            title: { runs: [{ text: 'Atoms & Molecules' }] },
            lengthSeconds: '720',
            isPlayable: true
          }
        }
      ]
    };

    axios.get.mockResolvedValueOnce({
      data: `<script>"INNERTUBE_API_KEY":"TEST_KEY","INNERTUBE_CLIENT_VERSION":"2.0"; var ytInitialData = ${JSON.stringify(
        page1Data
      )};</script>`
    });
    axios.post.mockResolvedValueOnce({ data: page2Data });

    const res = await fetchYoutubePlaylist('https://www.youtube.com/playlist?list=PLCHEM1234567');
    expect(res.playlistId).toBe('PLCHEM1234567');
    expect(res.playlistTitle).toBe('Full Chemistry Course');
    expect(res.totalCount).toBe(2);
    expect(res.videos[0].url).toBe('https://www.youtube.com/watch?v=aaaaaaaaaaa&list=PLCHEM1234567&index=1');
    expect(res.videos[1].url).toBe('https://www.youtube.com/watch?v=bbbbbbbbbbb&list=PLCHEM1234567&index=2');
  });

  test('fetchYoutubePlaylist falls back to RSS feed when ytInitialData is absent', async () => {
    axios.get
      .mockResolvedValueOnce({ data: '<html><body>No initial data</body></html>' })
      .mockResolvedValueOnce({
        data: `
          <feed>
            <title>Biology Series</title>
            <entry>
              <yt:videoId>ccccccccccc</yt:videoId>
              <title>Cell Structure &amp; Function</title>
              <author><name>BioLab</name></author>
            </entry>
          </feed>
        `
      });

    const res = await fetchYoutubePlaylist('https://www.youtube.com/playlist?list=PLBIO12345678');
    expect(res.playlistTitle).toBe('Biology Series');
    expect(res.totalCount).toBe(1);
    expect(res.videos[0].title).toBe('Cell Structure & Function');
  });

  test('fetchYoutubePlaylist rejects private WL/LL and Mix RD playlists', async () => {
    await expect(fetchYoutubePlaylist('https://www.youtube.com/playlist?list=WL')).rejects.toThrow(
      /private playlists/i
    );
    await expect(
      fetchYoutubePlaylist('https://www.youtube.com/watch?v=abc12345678&list=RDabc12345678')
    ).rejects.toThrow(/Mix playlists/i);
  });

  test('parseRssFeed parses entries cleanly', () => {
    const rss = `<feed><title>History</title><entry><yt:videoId>ddddddddddd</yt:videoId><title>Part 1</title></entry></feed>`;
    const parsed = parseRssFeed(rss, 'PLHIST123456');
    expect(parsed.playlistTitle).toBe('History');
    expect(parsed.videos).toHaveLength(1);
    expect(parsed.videos[0].videoId).toBe('ddddddddddd');
  });

  test('extractVideosFromYtData parses lockupViewModel and continuationItemViewModel while ignoring comment continuations', () => {
    const commentToken = Buffer.from('FEcomment_playlist_web_top_level').toString('base64');
    const nextPageToken = Buffer.from('VLPLLOCKUP123456_PAGE2').toString('base64');

    const ytData = {
      metadata: { playlistMetadataRenderer: { title: 'Modern Playlist Format' } },
      contents: {
        twoColumnBrowseResultsRenderer: {
          tabs: [
            {
              tabRenderer: {
                content: {
                  sectionListRenderer: {
                    contents: [
                      {
                        itemSectionRenderer: {
                          contents: [
                            {
                              lockupViewModel: {
                                contentId: 'vidA1111111',
                                contentType: 'LOCKUP_CONTENT_TYPE_VIDEO',
                                contentImage: {
                                  thumbnailViewModel: {
                                    image: {
                                      sources: [
                                        { url: 'https://i.ytimg.com/vi/vidA1111111/hqdefault.jpg?sqp=123' }
                                      ]
                                    },
                                    overlays: [
                                      {
                                        thumbnailBottomOverlayViewModel: {
                                          badges: [
                                            { thumbnailBadgeViewModel: { text: '14:25' } }
                                          ]
                                        }
                                      }
                                    ]
                                  }
                                },
                                metadata: {
                                  lockupMetadataViewModel: {
                                    title: { content: 'Modern Video 1' },
                                    image: {
                                      decoratedAvatarViewModel: {
                                        a11yLabel: 'Go to channel Science Hub'
                                      }
                                    }
                                  }
                                },
                                rendererContext: {
                                  commandContext: {
                                    onTap: {
                                      innertubeCommand: {
                                        watchEndpoint: {
                                          videoId: 'vidA1111111',
                                          index: 0
                                        }
                                      }
                                    }
                                  }
                                }
                              }
                            },
                            {
                              continuationItemViewModel: {
                                continuationCommand: {
                                  innertubeCommand: {
                                    continuationCommand: {
                                      token: nextPageToken
                                    }
                                  }
                                }
                              }
                            }
                          ]
                        }
                      }
                    ]
                  }
                }
              }
            }
          ]
        }
      },
      panels: [
        {
          continuationItemRenderer: {
            continuationEndpoint: {
              continuationCommand: { token: commentToken }
            }
          }
        }
      ]
    };

    const result = extractVideosFromYtData(ytData, 'PLLOCKUP123456');
    expect(result.playlistTitle).toBe('Modern Playlist Format');
    expect(result.videos).toHaveLength(1);
    expect(result.videos[0]).toMatchObject({
      videoId: 'vidA1111111',
      title: 'Modern Video 1',
      index: 1,
      durationText: '14:25',
      durationMinutes: 14,
      channelTitle: 'Science Hub',
      thumbnailUrl: 'https://i.ytimg.com/vi/vidA1111111/hqdefault.jpg'
    });
    expect(result.continuationToken).toBe(nextPageToken);
  });

  test('fetchYoutubePlaylist fetches 550+ videos across 6 continuation pages by default', async () => {
    const makeLockup = (num) => {
      const id = `vid${String(num).padStart(8, '0')}`;
      return {
        lockupViewModel: {
          contentId: id,
          contentType: 'LOCKUP_CONTENT_TYPE_VIDEO',
          metadata: {
            lockupMetadataViewModel: {
              title: { content: `Lecture ${num}` }
            }
          },
          rendererContext: {
            commandContext: {
              onTap: {
                innertubeCommand: {
                  watchEndpoint: { videoId: id, index: num - 1 }
                }
              }
            }
          }
        }
      };
    };

    const makeCont = (token) => ({
      continuationItemViewModel: {
        continuationCommand: {
          innertubeCommand: {
            continuationCommand: { token }
          }
        }
      }
    });

    const page1Items = Array.from({ length: 100 }, (_, i) => makeLockup(i + 1));
    page1Items.push(makeCont('PAGE_2_TOKEN'));

    const page1Data = {
      metadata: { playlistMetadataRenderer: { title: 'Mega Course 550' } },
      contents: {
        twoColumnBrowseResultsRenderer: {
          tabs: [
            {
              tabRenderer: {
                content: {
                  sectionListRenderer: {
                    contents: [{ itemSectionRenderer: { contents: page1Items } }]
                  }
                }
              }
            }
          ]
        }
      }
    };

    axios.get.mockResolvedValueOnce({
      data: `<script>"INNERTUBE_API_KEY":"TEST_KEY","INNERTUBE_CLIENT_VERSION":"2.0","visitorData":"VIS_1"; var ytInitialData = ${JSON.stringify(
        page1Data
      )};</script>`
    });

    // Pages 2..5 have 100 videos each, Page 6 has 50 videos (total 550)
    for (let p = 2; p <= 6; p++) {
      const start = (p - 1) * 100 + 1;
      const count = p === 6 ? 50 : 100;
      const items = Array.from({ length: count }, (_, i) => makeLockup(start + i));
      if (p < 6) items.push(makeCont(`PAGE_${p + 1}_TOKEN`));
      axios.post.mockResolvedValueOnce({
        data: {
          onResponseReceivedActions: [
            { appendContinuationItemsAction: { continuationItems: items } }
          ]
        }
      });
    }

    const res = await fetchYoutubePlaylist('https://www.youtube.com/playlist?list=PLMEGA5500000');
    expect(res.totalCount).toBe(550);
    expect(res.videos).toHaveLength(550);
    expect(res.videos[0].videoId).toBe('vid00000001');
    expect(res.videos[549].videoId).toBe('vid00000550');
    expect(res.videos[549].index).toBe(550);
    expect(axios.post).toHaveBeenCalledTimes(5);
  });
});
