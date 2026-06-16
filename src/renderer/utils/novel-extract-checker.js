/**
 * 小说抽取结果质量检查、AI 自检与跨切片合并。
 */

import { scanBagua } from './npc-checker.js';
import { SELF_CHECK_PROMPT, JSON_QUOTE_RULE } from './novel-extract-rules.js';
import { normalizeExtractionArray } from './novel-extract-format.js';
import { parseAiJsonArray } from './json-repair.js';

const TYPE_LABELS = {
  character: '角色',
  eventline: '事件线',
  timeline: '时间线',
  setting: '设定',
  item_trajectory: '物品轨迹'
};

const TYPE_RESULT_KEY = {
  character: 'characters',
  eventline: 'eventlines',
  timeline: 'timeline',
  setting: 'settings',
  item_trajectory: 'item_trajectories'
};

export function scanBaguaInExtraction(arr, type) {
  const issues = [];
  for (const text of collectText(arr, type)) {
    issues.push(...scanBagua(text));
  }
  const byType = {};
  for (const issue of issues) byType[issue.type] = (byType[issue.type] || 0) + 1;
  return { total: issues.length, byType, items: issues.slice(0, 30) };
}

function collectText(arr, type) {
  if (!Array.isArray(arr)) return [];
  const texts = [];
  const push = value => {
    if (typeof value === 'string' && value.trim()) texts.push(value);
  };

  for (const item of arr) {
    if (!item || typeof item !== 'object') continue;

    if (type === 'character') {
      push(item.appearance);
      const tracks = item.tracks || {};
      for (const value of Object.values(tracks)) {
        if (!Array.isArray(value)) continue;
        for (const node of value) collectDeepStrings(node, push);
      }
    } else {
      collectDeepStrings(item, push);
    }
  }
  return texts;
}

function collectDeepStrings(value, push) {
  if (typeof value === 'string') {
    push(value);
    return;
  }
  if (Array.isArray(value)) {
    for (const item of value) collectDeepStrings(item, push);
    return;
  }
  if (value && typeof value === 'object') {
    for (const child of Object.values(value)) collectDeepStrings(child, push);
  }
}

export function checkChapterReferences(arr, type) {
  if (!Array.isArray(arr)) return [];
  const issues = [];

  const missing = value => !value || String(value).trim() === '';
  const mark = (path, current = '') => issues.push({ path, expected: '章节号', current: current || '空' });

  arr.forEach((item, index) => {
    const itemName = item?.name || item?.stage_name || item?.item_name || `#${index + 1}`;

    if (type === 'character') {
      const tracks = item?.tracks || {};
      for (const [trackName, nodes] of Object.entries(tracks)) {
        if (!Array.isArray(nodes)) continue;
        nodes.forEach((node, nodeIndex) => {
          if (trackName !== '行为模式' && trackName !== '关系' && missing(node.chapter)) {
            mark(`${itemName}/${trackName}[${nodeIndex + 1}]`, node.chapter);
          }
          if (Array.isArray(node.behaviors)) {
            node.behaviors.forEach((b, bIndex) => {
              if (missing(b.chapter)) mark(`${itemName}/关系/${node.target || '未指定'}[${bIndex + 1}]`, b.chapter);
            });
          }
        });
      }
      return;
    }

    if (type === 'eventline') {
      if (item?.cause && missing(item.cause.chapter)) mark(`${itemName}/起因`, item.cause.chapter);
      (item?.passages || []).forEach((p, pIndex) => {
        if (missing(p.chapter)) mark(`${itemName}/经过[${pIndex + 1}]`, p.chapter);
      });
      if (item?.result && missing(item.result.chapter)) mark(`${itemName}/结果`, item.result.chapter);
      return;
    }

    if (type === 'timeline') {
      (item?.time_markers || []).forEach((t, tIndex) => {
        if (missing(t.chapter)) mark(`${itemName}/时间标记[${tIndex + 1}]`, t.chapter);
      });
      return;
    }

    if (type === 'setting') {
      if (item?.first_chapter !== undefined && missing(item.first_chapter)) mark(`${itemName}/首次出现`, item.first_chapter);
      return;
    }

    if (type === 'item_trajectory') {
      (item?.events || []).forEach((event, eventIndex) => {
        if (missing(event.chapter)) mark(`${itemName}/流转[${eventIndex + 1}]`, event.chapter);
      });
    }
  });

  return issues;
}

const ABSTRACT_LABEL_PATTERNS = [
  /温柔|善良|忠诚|腹黑|傲娇|冷漠|可爱|漂亮|强大|成熟|成长|蜕变/g,
  /深爱|信任|依赖|敌意|好感|暧昧|羁绊/g,
  /嘴角微微上扬|眼里闪过|带着.*?的口吻|不是.*?而是/g
];

export function checkAbstractRelationLabels(characters) {
  if (!Array.isArray(characters)) return [];
  const issues = [];

  for (const char of characters) {
    const tracks = char?.tracks || {};
    for (const rel of tracks.关系 || []) {
      scanAbstractText(rel.summary, issue => {
        issues.push({ char: char.name, target: rel.target, field: '关系概括', label: issue });
      });
      for (const b of rel.behaviors || []) {
        scanAbstractText(b.behavior, issue => {
          issues.push({ char: char.name, target: rel.target, field: '关系行为', label: issue });
        });
      }
    }
    for (const stage of tracks.行为模式 || []) {
      scanAbstractText(stage.decisions, issue => {
        issues.push({ char: char.name, stage: stage.stage, field: '行为模式', label: issue });
      });
    }
  }

  return issues;
}

function scanAbstractText(text, onHit) {
  if (typeof text !== 'string') return;
  for (const pattern of ABSTRACT_LABEL_PATTERNS) {
    pattern.lastIndex = 0;
    let match;
    while ((match = pattern.exec(text)) !== null) {
      onHit(match[0]);
      if (match.index === pattern.lastIndex) pattern.lastIndex++;
    }
  }
}

export async function aiSelfCheckExtraction(apiStore, extractionArray, type) {
  if (!apiStore.isConfigured) return extractionArray;
  if (!Array.isArray(extractionArray) || extractionArray.length === 0) return extractionArray;

  const sysMsg = `你是 SillyTavern 写卡审查专家。修正抽取结果，必须输出完整 JSON 数组。\n${JSON_QUOTE_RULE}`;
  const userPrompt = `${SELF_CHECK_PROMPT}\n\n## 当前类型\n${TYPE_LABELS[type] || type}\n\n## 当前抽取结果\n${JSON.stringify(extractionArray, null, 2)}`;

  try {
    const result = await apiStore.chat([
      { role: 'system', content: sysMsg },
      { role: 'user', content: userPrompt }
    ], {
      temperature: 0.25,
      maxTokens: apiStore.getModelMaxTokens(apiStore.activeProvider?.model)
    });
    const parsed = parseAiJsonArray(result);
    const normalized = normalizeExtractionArray(parsed, type);
    return normalized.length ? normalized : extractionArray;
  } catch {
    return extractionArray;
  }
}

export async function mergeR1R2(apiStore, r1Array, r2Array, type) {
  if (!Array.isArray(r1Array) || !Array.isArray(r2Array)) return r1Array || r2Array || [];
  if (!apiStore.isConfigured) return mergeArraysFallback(r1Array, r2Array, type);

  const prompt = `## 任务：合并两轮独立抽取结果

类型：${TYPE_LABELS[type] || type}

规则：
- 同名/同义条目合并，字段取并集，不丢独有事实。
- 数组字段去重并保留章节信息。
- 冲突时保留更具体、更有证据的版本。
- 输出完整 JSON 数组，字段结构与输入一致。

=== R1 ===
${JSON.stringify(r1Array, null, 2)}

=== R2 ===
${JSON.stringify(r2Array, null, 2)}

${JSON_QUOTE_RULE}`;

  try {
    const result = await apiStore.chat([
      { role: 'system', content: '你是信息合并引擎，只输出 JSON 数组。' },
      { role: 'user', content: prompt }
    ], {
      temperature: 0.25,
      maxTokens: apiStore.getModelMaxTokens(apiStore.activeProvider?.model)
    });
    const normalized = normalizeExtractionArray(parseAiJsonArray(result), type);
    return normalized.length ? normalized : mergeArraysFallback(r1Array, r2Array, type);
  } catch {
    return mergeArraysFallback(r1Array, r2Array, type);
  }
}

export async function mergeSameNameByAI(apiStore, array, type) {
  if (!Array.isArray(array) || array.length <= 1) return array || [];
  const groups = groupByPrimaryKey(array);
  const merged = [];

  for (const [name, items] of groups) {
    if (items.length === 1) {
      merged.push(items[0]);
      continue;
    }

    let item = null;
    if (apiStore.isConfigured) {
      item = await mergeGroupByAI(apiStore, name, items, type).catch(() => null);
      await sleep(13000);
    }
    merged.push(item || mergeItemsLocal(items));
  }

  return merged.filter(Boolean);
}

function groupByPrimaryKey(array) {
  const groups = new Map();
  for (const item of array) {
    const key = item?.name || item?.stage_name || item?.item_name || JSON.stringify(item);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(item);
  }
  return groups;
}

async function mergeGroupByAI(apiStore, name, items, type) {
  const prompt = `## 任务：合并跨切片同名条目

类型：${TYPE_LABELS[type] || type}
条目名：${name}

这些结果来自不同小说片段，请合并成 1 个信息最完整的对象。数组字段取并集并去重；字符串冲突时保留更具体的版本，必要时用“ / ”并列。

=== 待合并结果 ===
${JSON.stringify(items, null, 2)}

输出包含 1 个对象的 JSON 数组。
${JSON_QUOTE_RULE}`;

  const result = await apiStore.chat([
    { role: 'system', content: '你是信息合并引擎，只输出 JSON 数组。' },
    { role: 'user', content: prompt }
  ], {
    temperature: 0.2,
    maxTokens: apiStore.getModelMaxTokens(apiStore.activeProvider?.model)
  });

  const normalized = normalizeExtractionArray(parseAiJsonArray(result), type);
  return normalized[0] || null;
}

function mergeArraysFallback(r1, r2, type) {
  return [...groupByPrimaryKey([...(r1 || []), ...(r2 || [])]).values()]
    .map(items => normalizeExtractionArray([mergeItemsLocal(items)], type)[0])
    .filter(Boolean);
}

function mergeItemsLocal(items) {
  if (!items?.length) return null;
  return items.reduce((acc, item) => mergeValuesLocal(acc, item), JSON.parse(JSON.stringify(items[0])));
}

function mergeValuesLocal(a, b) {
  if (a == null || a === '') return b;
  if (b == null || b === '') return a;
  if (Array.isArray(a) && Array.isArray(b)) {
    const seen = new Set(a.map(stableStringify));
    const result = [...a];
    for (const item of b) {
      const key = stableStringify(item);
      if (!seen.has(key)) {
        seen.add(key);
        result.push(item);
      }
    }
    return result;
  }
  if (typeof a === 'object' && typeof b === 'object' && !Array.isArray(a) && !Array.isArray(b)) {
    const result = { ...a };
    for (const [key, value] of Object.entries(b)) result[key] = mergeValuesLocal(result[key], value);
    return result;
  }
  if (typeof a === 'string' && typeof b === 'string') {
    if (a === b || a.includes(b)) return a;
    if (b.includes(a)) return b;
    return `${a} / ${b}`;
  }
  return a;
}

function stableStringify(value) {
  if (!value || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  return `{${Object.keys(value).sort().map(k => `${k}:${stableStringify(value[k])}`).join(',')}}`;
}

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

export function summarizeExtractionQuality(extraction) {
  let baguaCount = 0;
  let missingChapterCount = 0;

  for (const [type, resultKey] of Object.entries(TYPE_RESULT_KEY)) {
    const arr = extraction[resultKey] || [];
    baguaCount += scanBaguaInExtraction(arr, type).total;
    missingChapterCount += checkChapterReferences(arr, type).length;
  }

  const abstractLabelCount = checkAbstractRelationLabels(extraction.characters).length;
  const totalIssues = baguaCount + missingChapterCount + abstractLabelCount;
  const score = Math.max(0, 100 - baguaCount * 2 - missingChapterCount - abstractLabelCount * 3);
  const suggestions = [];

  if (baguaCount > 0) suggestions.push(`${baguaCount} 处八股化表达，建议运行 AI 自检。`);
  if (missingChapterCount > 0) suggestions.push(`${missingChapterCount} 个事实缺少章节号。`);
  if (abstractLabelCount > 0) suggestions.push(`${abstractLabelCount} 处关系或行为仍偏抽象。`);
  if (totalIssues === 0) suggestions.push('未发现明显质量问题。');

  return { score, baguaCount, missingChapterCount, abstractLabelCount, totalIssues, suggestions };
}
