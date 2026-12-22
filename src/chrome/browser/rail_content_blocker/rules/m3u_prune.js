function m3uPrune(needle, address) {
  const matchesSegment = toMatcher(needle);
  const matchesRequest = createRequestMatcher(address || '*');
  const playlistTags =
      /^#(EXTM3U|EXT-X-(VERSION|TARGETDURATION|MEDIA-SEQUENCE|DISCONTINUITY|PLAYLIST-TYPE|MAP|KEY|INDEPENDENT-SEGMENTS|START|ENDLIST))/;

  const prune = text => {
    if (!text.trimStart().startsWith('#EXTM3U')) {
      return text;
    }
    const kept = [];
    let segment = [];
    for (const line of text.split('\n')) {
      segment.push(line);
      if (!line.trim() || line.startsWith('#')) {
        continue;
      }
      kept.push(...(matchesSegment(segment.join('\n')) ?
          segment.filter(tag => playlistTags.test(tag)) : segment));
      segment = [];
    }
    return [...kept, ...segment].join('\n');
  };

  rewriteFetchText(matchesRequest, prune);
  rewriteXhrText(matchesRequest, prune);
}
