function requestWithoutAds(adFreeParams) {
  const adFields = ['playerAds', 'adPlacements', 'adSlots'];
  const adFreeBytes = atob(adFreeParams);
  const adFreeField = adFreeBytes.slice(3, 5);

  const addAdFreeParams = params => {
    if (!params) {
      return adFreeParams;
    }
    try {
      const bytes = atob(
          decodeURIComponent(params).replaceAll('-', '+').replaceAll('_', '/'));
      if (bytes.includes(adFreeField)) {
        return params;
      }
      return btoa(bytes + adFreeBytes)
          .replaceAll('+', '-')
          .replaceAll('/', '_');
    } catch {
      return params;
    }
  };

  const hasPremium = () =>
      window.ytInitialData?.topbar?.desktopTopbarRenderer?.logo
          ?.topbarLogoRenderer?.iconImage?.iconType === 'YOUTUBE_PREMIUM_LOGO';

  JSON.stringify = new Proxy(JSON.stringify, {
    apply: (target, self, args) => {
      const request = args[0];
      if (request?.context?.client?.clientName === 'WEB') {
        const playerRequest = request.playerRequest ?? request;
        if (playerRequest.playbackContext && playerRequest.videoId &&
            !hasPremium()) {
          playerRequest.params = addAdFreeParams(playerRequest.params);
        }
      }
      return Reflect.apply(target, self, args);
    },
  });

  let initialResponse = window.ytInitialPlayerResponse;
  let pendingResponse = null;

  const seekOncePlaying = (player, videoId, seconds) => {
    const seek = event => {
      if (!player.contains(event.target)) {
        return;
      }
      document.removeEventListener('playing', seek, true);
      if (player.getVideoData?.().video_id === videoId) {
        player.seekTo(seconds, true);
      }
    };
    document.addEventListener('playing', seek, true);
  };

  const requestAgain = () => {
    const player = document.getElementById('movie_player');
    if (!pendingResponse || document.visibilityState !== 'visible' ||
        typeof player?.loadVideoById !== 'function') {
      return;
    }
    const {videoDetails, playerConfig} = pendingResponse;
    pendingResponse = null;
    playerObserver.disconnect();
    document.removeEventListener('visibilitychange', requestAgain);
    const startSeconds = playerConfig?.playbackStartConfig?.startSeconds ?? 0;
    if (player.getCurrentTime?.() > startSeconds + 1) {
      return;
    }
    if (startSeconds > 0) {
      seekOncePlaying(player, videoDetails.videoId, startSeconds);
    }
    player.loadVideoById(videoDetails.videoId);
  };
  const playerObserver = new MutationObserver(requestAgain);

  Object.defineProperty(window, 'ytInitialPlayerResponse', {
    configurable: true,
    enumerable: true,
    get: () => initialResponse,
    set: response => {
      initialResponse = response;
      if (!response) {
        return;
      }
      const hadAds = adFields.some(field => response[field]);
      for (const field of [...adFields, 'adBreakHeartbeatParams']) {
        delete response[field];
      }
      if (hadAds && response.videoDetails &&
          location.hostname === 'www.youtube.com' &&
          location.pathname === '/watch') {
        pendingResponse = response;
        playerObserver.observe(document, {childList: true, subtree: true});
        document.addEventListener('visibilitychange', requestAgain);
      }
    },
  });
}
