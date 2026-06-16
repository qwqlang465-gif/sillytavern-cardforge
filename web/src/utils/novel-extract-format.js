/**
 * 小说抽取结果的数据结构、切片与世界书转换。
 */

export function emptyExtraction() {
  return {
    characters: [],
    eventlines: [],
    timeline: [],
    settings: [],
    item_trajectories: [],
    continuation_summary: null
  };
}

export function emptyWorldPrefs() {
  return {
    defaultDepth: 4,
    probability: 100,
    insertionOrder: 100,
    scanDepth: null,
    maxContentLength: 0,
    constantGroups: ['主线', '时间线', '世界观常识', '衔接摘要'],
    selectiveGroups: ['角色', '事件线', '设定', '物品']
  };
}

export function emptyExtractConfig() {
  return {
    novelName: '',
    chapterName: '',
    protagonistName: '',
    userMode: 'replace',
    enableR2DoubleCheck: false,
    enableContinuationSummary: true,
    enableSelfCheck: false,
    autoConsolidate: true,
    chunkStrategy: 'auto',
    chaptersPerChunk: 5,
    wordsPerChunk: 10000,
    chapterRangeStart: 1,
    chapterRangeEnd: 0,
    selectedTypes: ['character', 'eventline', 'timeline', 'setting', 'item_trajectory'],
    worldPrefs: emptyWorldPrefs()
  };
}

const CHAPTER_HEADING_RE = /^[\s]*(?:第[一二三四五六七八九十百千万零〇两\d]+[章节话卷回部集篇].*|(?:Chapter|Episode|Part|Scene)\s+\d+.*|序章|楔子|引子|终章|尾声|番外.*)$/im;
const CHAPTER_SPLIT_RE = /(?=^[\s]*(?:第[一二三四五六七八九十百千万零〇两\d]+[章节话卷回部集篇].*|(?:Chapter|Episode|Part|Scene)\s+\d+.*|序章|楔子|引子|终章|尾声|番外.*)$)/gim;

export function chunkNovel(text, opts = {}) {
  const source = normalizeText(text);
  const strategy = opts.strategy || 'auto';
  const chaptersPerChunk = clampInt(opts.chaptersPerChunk, 1, 30, 5);
  const wordsPerChunk = clampInt(opts.wordsPerChunk, 1000, 200000, 10000);

  if (!source) {
    return { strategy: 'words', chunks: [], totalChapters: 0, fallback: false };
  }

  if (strategy === 'auto' || strategy === 'chapter') {
    const chapters = splitByChapters(source);
    if (chapters.length >= 2 || strategy === 'chapter') {
      return {
        strategy: 'chapter',
        chunks: groupChapters(chapters, chaptersPerChunk),
        totalChapters: chapters.length,
        fallback: false
      };
    }
  }

  return {
    strategy: 'words',
    chunks: splitByWords(source, wordsPerChunk),
    totalChapters: 0,
    fallback: strategy === 'auto'
  };
}

function normalizeText(text) {
  return String(text || '')
    .replace(/\r\n?/g, '\n')
    .replace(/\u3000/g, ' ')
    .trim();
}

function splitByChapters(text) {
  if (!CHAPTER_HEADING_RE.test(text)) return [];
  return text.split(CHAPTER_SPLIT_RE)
    .map(s => s.trim())
    .filter(s => s.length > 50);
}

function groupChapters(chapters, chaptersPerChunk) {
  const chunks = [];
  for (let i = 0; i < chapters.length; i += chaptersPerChunk) {
    chunks.push(chapters.slice(i, i + chaptersPerChunk).join('\n\n'));
  }
  return chunks.length ? chunks : chapters;
}

function splitByWords(text, wordsPerChunk) {
  const chunks = [];
  let start = 0;
  while (start < text.length) {
    let end = Math.min(start + wordsPerChunk, text.length);
    if (end < text.length) {
      const probe = text.slice(Math.max(start, end - 300), end + 300);
      const sentenceBreak = Math.max(
        probe.lastIndexOf('。'),
        probe.lastIndexOf('！'),
        probe.lastIndexOf('？'),
        probe.lastIndexOf('\n')
      );
      if (sentenceBreak > 0) {
        end = Math.max(start + 500, Math.max(start, end - 300) + sentenceBreak + 1);
      }
    }
    chunks.push(text.slice(start, end).trim());
    start = end;
  }
  return chunks.filter(Boolean);
}

function clampInt(value, min, max, fallback) {
  const n = Number.parseInt(value, 10);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

export function extractionToWorldEntries(extraction, config = {}) {
  const prefs = { ...emptyWorldPrefs(), ...(config.worldPrefs || {}) };
  const entries = [];
  const prefix = config.chapterName ? `[${config.chapterName}] ` : '';
  const majorCount = (extraction.characters || []).filter(c => c.role === 'major').length;
  const isMultiChar = majorCount > 1;

  for (const char of extraction.characters || []) {
    const group = char.role === 'major' ? '角色' : '次要角色';
    entries.push(buildEntry({
      comment: `${prefix}${group}:${char.name}`,
      keys: [char.name],
      content: limitContent(characterToYaml(char), prefs.maxContentLength),
      group,
      constant: char.role === 'major' && !isMultiChar,
      selective: char.role !== 'major' || isMultiChar,
      position: char.role === 'major' && !isMultiChar ? 'before_char' : 'after_char',
      prefs
    }));
  }

  for (const event of extraction.eventlines || []) {
    const group = event.type === '主线' ? '主线' : '事件线';
    entries.push(buildEntry({
      comment: `${prefix}事件线:${event.type || '支线'}:${event.name}`,
      keys: buildEventlineKeys(event),
      content: limitContent(eventlineToYaml(event), prefs.maxContentLength),
      group,
      constant: event.type === '主线',
      selective: event.type !== '主线',
      position: event.type === '主线' ? 'before_char' : 'after_char',
      prefs
    }));
  }

  for (const stage of extraction.timeline || []) {
    entries.push(buildEntry({
      comment: `${prefix}时间线:${stage.stage_name}`,
      keys: [],
      content: limitContent(timelineStageToYaml(stage), prefs.maxContentLength),
      group: '时间线',
      constant: true,
      selective: false,
      position: 'before_char',
      prefs
    }));
  }

  for (const setting of extraction.settings || []) {
    const group = setting.subtype || '设定';
    entries.push(buildEntry({
      comment: `${prefix}设定:${group}:${setting.name}`,
      keys: [setting.name],
      content: limitContent(settingToYaml(setting), prefs.maxContentLength),
      group,
      constant: group === '世界观常识',
      selective: group !== '世界观常识',
      position: group === '世界观常识' ? 'before_char' : 'after_char',
      prefs
    }));
  }

  for (const item of extraction.item_trajectories || []) {
    entries.push(buildEntry({
      comment: `${prefix}物品:${item.item_name}`,
      keys: [item.item_name],
      content: limitContent(itemTrajectoryToYaml(item), prefs.maxContentLength),
      group: '物品',
      constant: false,
      selective: true,
      position: 'after_char',
      prefs
    }));
  }

  if (extraction.continuation_summary) {
    entries.push(buildEntry({
      comment: `${prefix}衔接摘要`,
      keys: [],
      content: continuationToYaml(extraction.continuation_summary),
      group: '衔接摘要',
      constant: true,
      selective: false,
      position: 'before_char',
      prefs
    }));
  }

  return entries;
}

function buildEntry({ comment, keys, content, group, constant, selective, position, prefs }) {
  const pos = position || 'after_char';
  return {
    comment,
    keys: unique(keys || []),
    secondary_keys: [],
    content,
    constant,
    selective,
    enabled: true,
    position: pos,
    insertion_order: prefs.insertionOrder,
    extensions: {
      position: pos === 'before_char' ? 0 : 1,
      depth: prefs.defaultDepth,
      scan_depth: prefs.scanDepth === '' ? null : prefs.scanDepth,
      probability: prefs.probability,
      useProbability: true,
      selectiveLogic: 0,
      group,
      group_weight: 100,
      exclude_recursion: true,
      prevent_recursion: !constant
    }
  };
}

function unique(list) {
  return [...new Set(list.map(v => String(v || '').trim()).filter(Boolean))];
}

function limitContent(content, maxLen) {
  const n = Number(maxLen) || 0;
  if (n <= 0 || content.length <= n) return content;
  return content.slice(0, Math.max(0, n - 20)).trimEnd() + '\n...';
}

function buildEventlineKeys(event) {
  const keys = [event.name];
  for (const p of event.passages || []) {
    if (Array.isArray(p.key_characters)) keys.push(...p.key_characters.slice(0, 4));
  }
  return unique(keys);
}

function characterToYaml(char) {
  const lines = [];
  lines.push(`角色: ${safe(char.name)}`);
  lines.push(`类型: ${char.role === 'major' ? '重要角色' : '次要角色'}`);
  if (char.first_chapter) lines.push(`首次出现: ${safe(char.first_chapter)}`);
  if (char.last_chapter) lines.push(`最后出现: ${safe(char.last_chapter)}`);
  appendObject(lines, '基础信息', char.basic);
  if (char.appearance) lines.push(`外貌特征: ${safe(char.appearance)}`);

  const tracks = char.tracks || {};
  appendTrack(lines, '境界轨迹', tracks.境界, t => `[${chapter(t.chapter)}] ${safe(t.state)}${t.evidence ? ` / 证据: ${safe(t.evidence)}` : ''}`);
  appendTrack(lines, '位置轨迹', tracks.位置, t => `[${chapter(t.chapter)}] ${safe(t.location)}`);
  appendTrack(lines, '物品轨迹', tracks.物品, t => `[${chapter(t.chapter)}] ${safe(t.action)} ${safe(t.item)}${t.source ? ` / 来源: ${safe(t.source)}` : ''}${t.destination ? ` / 去向: ${safe(t.destination)}` : ''}`);

  if (Array.isArray(tracks.关系) && tracks.关系.length) {
    lines.push('关系:');
    for (const rel of tracks.关系) {
      lines.push(`  与 ${safe(rel.target || '未指定对象')}:`);
      for (const b of rel.behaviors || []) {
        lines.push(`    - [${chapter(b.chapter)}] ${safe(b.behavior)}${b.context ? ` / ${safe(b.context)}` : ''}`);
      }
      if (rel.summary) lines.push(`    互动特征: ${safe(rel.summary)}`);
      if (rel.boundary) lines.push(`    原文边界: ${safe(rel.boundary)}`);
    }
  }

  if (Array.isArray(tracks.行为模式) && tracks.行为模式.length) {
    lines.push('行为模式:');
    for (const stage of tracks.行为模式) {
      lines.push(`  ${safe(stage.stage || '阶段')}: ${safe(stage.range || '未明确范围')}`);
      for (const d of stage.dialogues || []) lines.push(`    台词: ${safe(d)}`);
      if (stage.decisions) lines.push(`    决策倾向: ${safe(stage.decisions)}`);
    }
  }

  return lines.join('\n');
}

function eventlineToYaml(event) {
  const lines = [];
  lines.push(`事件线: ${safe(event.name)}`);
  lines.push(`类型: ${safe(event.type || '支线')}`);
  appendEventPoint(lines, '起因', event.cause);
  if (Array.isArray(event.passages) && event.passages.length) {
    lines.push('经过:');
    event.passages.forEach((p, i) => {
      lines.push(`  ${i + 1}. [${chapter(p.chapter)}] ${safe(p.node)}`);
      if (p.location) lines.push(`     地点: ${safe(p.location)}`);
      if (Array.isArray(p.key_characters) && p.key_characters.length) lines.push(`     关键人物: ${p.key_characters.map(safe).join('、')}`);
      if (p.dialogue) lines.push(`     代表台词: ${safe(p.dialogue)}`);
    });
  }
  appendEventPoint(lines, '结果', event.result);
  if (event.follow_up) lines.push(`后续影响: ${safe(event.follow_up)}`);
  return lines.join('\n');
}

function appendEventPoint(lines, label, point) {
  if (!point) return;
  lines.push(`${label}:`);
  lines.push(`  章节: ${chapter(point.chapter)}`);
  if (point.summary) lines.push(`  概括: ${safe(point.summary)}`);
  if (point.dialogue) lines.push(`  代表台词: ${safe(point.dialogue)}`);
}

function timelineStageToYaml(stage) {
  const lines = [];
  lines.push(`时间线阶段: ${safe(stage.stage_name)}`);
  if (stage.chapter_range) lines.push(`章节范围: ${safe(stage.chapter_range)}`);
  appendTrack(lines, '时间标记', stage.time_markers, t => `[${chapter(t.chapter)}] ${safe(t.raw)}${t.annotation ? ` / ${safe(t.annotation)}` : ''}`);
  if (stage.summary) lines.push(`概括: ${safe(stage.summary)}`);
  if (stage.protagonist_status) lines.push(`主角状态: ${safe(stage.protagonist_status)}`);
  return lines.join('\n');
}

function settingToYaml(setting) {
  const lines = [];
  lines.push(`${safe(setting.subtype || '设定')}: ${safe(setting.name)}`);
  if (setting.level) lines.push(`等级: ${safe(setting.level)}`);
  if (setting.grade) lines.push(`品级: ${safe(setting.grade)}`);
  if (setting.user) lines.push(`使用者: ${safe(setting.user)}`);
  if (setting.refiner) lines.push(`炼制者: ${safe(setting.refiner)}`);
  if (setting.first_chapter) lines.push(`首次出现: ${safe(setting.first_chapter)}`);
  if (setting.effect) lines.push(`效果: ${safe(setting.effect)}`);
  if (setting.description) lines.push(`说明: ${safe(setting.description)}`);
  return lines.join('\n');
}

function itemTrajectoryToYaml(item) {
  const lines = [];
  lines.push(`物品: ${safe(item.item_name)}`);
  if (item.owner) lines.push(`关联持有者: ${safe(item.owner)}`);
  appendTrack(lines, '流转记录', item.events, e => `[${chapter(e.chapter)}] ${safe(e.action || '获得')}${e.source ? ` / 来源: ${safe(e.source)}` : ''}${e.destination ? ` / 去向: ${safe(e.destination)}` : ''}${e.evidence ? ` / 证据: ${safe(e.evidence)}` : ''}`);
  return lines.join('\n');
}

function continuationToYaml(summary) {
  return `跨篇章衔接摘要:\n${JSON.stringify(summary, null, 2)}`;
}

function appendObject(lines, title, obj) {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return;
  const pairs = Object.entries(obj).filter(([, v]) => v !== null && v !== undefined && String(v).trim());
  if (!pairs.length) return;
  lines.push(`${title}:`);
  for (const [k, v] of pairs) lines.push(`  ${k}: ${safe(v)}`);
}

function appendTrack(lines, title, arr, render) {
  if (!Array.isArray(arr) || !arr.length) return;
  lines.push(`${title}:`);
  for (const item of arr) lines.push(`  - ${render(item)}`);
}

function chapter(value) {
  return safe(value || '未明确章节');
}

function safe(value) {
  if (value === null || value === undefined) return '';
  const s = String(value).replace(/\s+/g, ' ').trim();
  if (/[:#\n"]/.test(s)) return `"${s.replace(/"/g, '\\"')}"`;
  return s;
}

export function normalizeExtractionArray(arr, type) {
  if (!Array.isArray(arr)) return [];
  return arr
    .filter(item => item && typeof item === 'object')
    .map(item => normalizeExtractionItem(item, type))
    .filter(Boolean);
}

function normalizeExtractionItem(item, type) {
  if (type === 'character') {
    if (!item.name) return null;
    const tracks = item.tracks || {};
    return {
      name: String(item.name).trim(),
      role: item.role === 'major' ? 'major' : 'minor',
      first_chapter: item.first_chapter || '',
      last_chapter: item.last_chapter || '',
      basic: item.basic && typeof item.basic === 'object' ? item.basic : {},
      appearance: item.appearance || '',
      tracks: {
        境界: asArray(tracks.境界),
        位置: asArray(tracks.位置),
        物品: asArray(tracks.物品),
        关系: asArray(tracks.关系),
        行为模式: asArray(tracks.行为模式)
      }
    };
  }

  if (type === 'eventline') {
    if (!item.name) return null;
    const validTypes = ['主线', '支线', '暗线', '伏笔'];
    return {
      name: String(item.name).trim(),
      type: validTypes.includes(item.type) ? item.type : '支线',
      cause: item.cause || null,
      passages: asArray(item.passages),
      result: item.result || null,
      follow_up: item.follow_up || ''
    };
  }

  if (type === 'timeline') {
    if (!item.stage_name) return null;
    return {
      stage_name: String(item.stage_name).trim(),
      chapter_range: item.chapter_range || '',
      time_markers: asArray(item.time_markers),
      summary: item.summary || '',
      protagonist_status: item.protagonist_status || ''
    };
  }

  if (type === 'setting') {
    if (!item.name) return null;
    const validSubtypes = ['功法', '丹药', '地理', '势力', '世界观常识'];
    return {
      ...item,
      subtype: validSubtypes.includes(item.subtype) ? item.subtype : '世界观常识',
      name: String(item.name).trim(),
      first_chapter: item.first_chapter || ''
    };
  }

  if (type === 'item_trajectory') {
    if (!item.item_name) return null;
    return {
      item_name: String(item.item_name).trim(),
      owner: item.owner || '',
      events: asArray(item.events).map(e => ({
        chapter: e.chapter || '未明确章节',
        action: ['获得', '消耗', '转赠'].includes(e.action) ? e.action : '获得',
        source: e.source || '',
        destination: e.destination || '',
        evidence: e.evidence || ''
      }))
    };
  }

  return null;
}

function asArray(value) {
  return Array.isArray(value) ? value : [];
}

export function estimateTotalCalls(chunkCount, selectedTypes, enableR2 = false, enableContinuationSummary = false) {
  const typeCount = Array.isArray(selectedTypes) ? selectedTypes.length : 5;
  const baseCalls = chunkCount * typeCount;
  return baseCalls * (enableR2 ? 2 : 1) + (enableContinuationSummary ? 1 : 0);
}

export function estimateTotalTime(totalCalls, intervalMs = 13000) {
  return Math.ceil(totalCalls * intervalMs / 1000);
}

export function estimateTokens(text) {
  return Math.round((text || '').length * 1.3);
}
