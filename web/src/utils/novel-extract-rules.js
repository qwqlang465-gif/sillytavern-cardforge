/**
 * 小说转世界书：抽取规则与 prompt 模板。
 */

import { BAGUA_PATTERNS, JSON_QUOTE_RULE } from './npc-rules.js';
export { BAGUA_PATTERNS, JSON_QUOTE_RULE };

export const EXTRACTION_TYPES = [
  { key: 'character', label: '角色', desc: '身份、外貌、境界/位置/物品/关系/行为轨迹' },
  { key: 'eventline', label: '事件线', desc: '主线、支线、暗线、伏笔的起因经过结果' },
  { key: 'timeline', label: '时间线', desc: '阶段、章节范围、时间标记、主角状态' },
  { key: 'setting', label: '设定', desc: '功法、丹药、地理、势力、世界观常识' },
  { key: 'item_trajectory', label: '物品轨迹', desc: '关键物品的获得、转赠、消耗记录' }
];

export const FILTER_LIMITS = {
  minor_characters: 15,
  side_storylines_total: 10,
  techniques: 10,
  pills: 10,
  geo_factions: 10,
  worldview_per_subsystem: 1
};

export const PROTAGONIST_MODES = [
  {
    value: 'replace',
    label: '{{user}} 替代小说主角',
    desc: '玩家代入原文主角，原文主角不单独建条目。'
  },
  {
    value: 'npc',
    label: '主角作为 NPC 保留',
    desc: '原文主角作为可互动 NPC 写入世界书，玩家是另一个人。'
  }
];

export const WRITING_RULES_BASE = `## 写卡铁律

1. 只写原文能支持的信息。不能补设定、不能编章节、不能把推测写成事实。
2. 每条事实都要尽量带章节号；原文没有章节标题时写“未明确章节”。
3. 用具体行为替代抽象标签。不要写“温柔、忠诚、腹黑、傲娇”，要写“第12章主动替对方挡下盘问”。
4. 外貌只提原文明确或有辨识度的特征，避免万能美人描写。
5. 关系必须落在行为证据上，避免“深爱、信任、敌意”这类空标签。
6. 事件线类型只允许：主线、支线、暗线、伏笔。
7. 输出必须是合法 JSON，不要输出 markdown 解释。`;

export function buildProtagonistRule(userMode, protagonistName) {
  const name = protagonistName || '未指定主角';
  if (userMode === 'replace') {
    return `## 主角处理规则
- 原文中的“${name}”等同于 {{user}}。
- 不为“${name}”单独建立角色条目。
- 其他角色与主角的关系写成“与 {{user}} 的关系”，必须给出具体互动和章节。`;
  }

  return `## 主角处理规则
- 原文中的“${name}”作为 NPC 保留，按普通重要角色输出完整条目。
- {{user}} 不出现在抽取结果里。
- 角色关系按原文写，不要主动改成与 {{user}} 的关系。`;
}

export const EXTRACT_CHARACTER_PROMPT = `## 任务：抽取角色

输出小说片段中值得写进世界书的角色。路人不收录。

收录标准：
- 重要角色：反复出场、参与关键事件、和主角或核心剧情有明确互动。
- 次要角色：本片段有可复用信息，但重要性不足；最多 ${FILTER_LIMITS.minor_characters} 个。

JSON 数组格式：
[
  {
    "name": "角色名",
    "role": "major 或 minor",
    "first_chapter": "首次出现章节",
    "last_chapter": "最后出现章节",
    "basic": {
      "身份": "宗门外门弟子/城主/医师等",
      "年龄": "原文明确才写",
      "性别": "男/女/其他/未明确"
    },
    "appearance": "有辨识度的外貌特征",
    "tracks": {
      "境界": [
        { "chapter": "第X章", "state": "境界/能力状态", "evidence": "原文证据短句" }
      ],
      "位置": [
        { "chapter": "第X章", "location": "地点" }
      ],
      "物品": [
        { "chapter": "第X章", "action": "获得/消耗/转赠", "item": "物品名", "source": "来源", "destination": "去向" }
      ],
      "关系": [
        {
          "target": "对方角色名",
          "behaviors": [
            { "chapter": "第X章", "behavior": "具体互动行为", "context": "语境或原文短句" }
          ],
          "summary": "基于行为的关系概括",
          "boundary": "原文明示的边界或未发展到的程度"
        }
      ],
      "行为模式": [
        {
          "stage": "阶段名",
          "range": "章节范围",
          "dialogues": ["代表性台词，带章节"],
          "decisions": "面对选择时的具体做法"
        }
      ]
    }
  }
]

${JSON_QUOTE_RULE}
只输出 JSON 数组。`;

export const EXTRACT_EVENTLINE_PROMPT = `## 任务：抽取事件线

按事件线整理剧情，只输出会影响后续 RP 或世界书触发的信息。
类型只允许：主线、支线、暗线、伏笔。支线/暗线/伏笔合计最多 ${FILTER_LIMITS.side_storylines_total} 条。

JSON 数组格式：
[
  {
    "name": "事件线名称",
    "type": "主线/支线/暗线/伏笔",
    "cause": {
      "chapter": "第X章",
      "summary": "起因一句话",
      "dialogue": "代表性台词或原文短句"
    },
    "passages": [
      {
        "chapter": "第X章",
        "node": "关键节点",
        "location": "地点",
        "key_characters": ["角色1", "角色2"],
        "dialogue": "代表性台词或原文短句"
      }
    ],
    "result": {
      "chapter": "第X章",
      "summary": "结果一句话",
      "dialogue": "代表性台词或原文短句"
    },
    "follow_up": "后续影响；没有则空字符串"
  }
]

${JSON_QUOTE_RULE}
只输出 JSON 数组。`;

export const EXTRACT_TIMELINE_PROMPT = `## 任务：抽取时间线

按阶段划分小说片段，记录章节范围、时间标记、主角/核心势力状态。

JSON 数组格式：
[
  {
    "stage_name": "阶段名称",
    "chapter_range": "第X章-第Y章",
    "time_markers": [
      { "chapter": "第X章", "raw": "原文时间表述", "annotation": "推算说明" }
    ],
    "summary": "本阶段100字以内概括",
    "protagonist_status": "阶段结束时主角状态"
  }
]

只收明确时间：几年、几月、几天、年龄、闭关时长、事件间隔。
不收未来预测、纯背景历史、别人回忆里无法定位到主线时间的年龄。

${JSON_QUOTE_RULE}
只输出 JSON 数组。`;

export const EXTRACT_SETTING_PROMPT = `## 任务：抽取世界观设定

严格筛选，不要把所有名词都收录。子类只允许：功法、丹药、地理、势力、世界观常识。

筛选上限：
- 功法/斗技：${FILTER_LIMITS.techniques} 条，主角使用多次或影响主线才收。
- 丹药：${FILTER_LIMITS.pills} 条，反复出现或影响剧情才收。
- 地理/势力：合计 ${FILTER_LIMITS.geo_factions} 条，反复提及或影响路线才收。
- 世界观常识：每个子系统只保留最关键的 1 条。

JSON 数组格式：
[
  {
    "subtype": "功法/丹药/地理/势力/世界观常识",
    "name": "设定名称",
    "level": "等级，适用于功法",
    "grade": "品级，适用于丹药",
    "user": "使用者",
    "refiner": "炼制者",
    "first_chapter": "第X章",
    "effect": "效果或用途",
    "description": "设定说明"
  }
]

${JSON_QUOTE_RULE}
只输出 JSON 数组。`;

export const EXTRACT_ITEM_TRAJECTORY_PROMPT = `## 任务：抽取关键物品轨迹

只追踪对主角或核心剧情有意义的物品：传家宝、剧情触发物、关键道具、会改变局势的物品。
不追踪普通钱币、低价值消耗品、纯设定名词。

关键规则：只记录获得、消耗、转赠事件，不写“当前持有”快照。RP 时可根据获得/消耗记录动态判断。

JSON 数组格式：
[
  {
    "item_name": "物品名",
    "owner": "持有者",
    "events": [
      { "chapter": "第X章", "action": "获得/消耗/转赠", "source": "来源", "destination": "去向", "evidence": "原文证据短句" }
    ]
  }
]

${JSON_QUOTE_RULE}
只输出 JSON 数组。`;

export const SELF_CHECK_PROMPT = `## 任务：自检并修正抽取结果

逐条检查：
1. 事实是否带章节号；缺失时补“未明确章节”，禁止编造。
2. 是否有抽象关系标签；改成具体行为证据。
3. 是否有八股化表达；改成白描。
4. 事件线类型是否超出四类；强制归为主线/支线/暗线/伏笔。
5. 代表性台词是否属于对应角色；不确定则删除。

输出修正后的完整 JSON 数组，不输出解释。

${JSON_QUOTE_RULE}`;

export const R2_OFFSET_PROMPT = `## R2 补漏视角

这次作为第二轮独立抽取，重点补 R1 容易漏掉的信息：
1. 次要角色和主角的渐进互动。
2. 中后段章节里的行为模式与台词样本。
3. 商业竞争、势力博弈、伏笔、暗线。
4. 物品转手、消耗、遗失等轨迹节点。

字段结构必须保持不变。`;

export const CONTINUATION_SUMMARY_PROMPT = `## 任务：生成跨篇章衔接摘要

从当前抽取结果里提炼能传给下一批章节的状态。不要概括原文风格，只写可延续状态。

输出 JSON 对象：
{
  "previous_chapter_name": "当前篇章名",
  "protagonist_end_state": {
    "境界": "当前境界或能力状态",
    "持有物品": ["仍然持有的关键物品"],
    "位置": "最后明确位置",
    "其他状态": "伤势、身份、任务等"
  },
  "time_position": "时间定位",
  "unfinished_event_lines": [
    { "name": "事件线名", "type": "主线/支线/暗线/伏笔", "follow_up": "未结影响" }
  ],
  "important_characters": [
    { "name": "角色名", "end_state": "最后状态", "items_held": ["关键物品"] }
  ],
  "key_relationships": [
    { "from": "角色A", "to": "角色B", "current_state": "最后一次明确互动后的关系状态" }
  ],
  "established_settings": {
    "境界体系": "简述",
    "势力格局": "简述",
    "其他": ["关键设定"]
  }
}

${JSON_QUOTE_RULE}
只输出 JSON 对象。`;

export const CHAPTER_REGEXES = [
  /^[\s]*(第[一二三四五六七八九十百千万零〇两\d]+[章节话卷回部集篇].*)$/m,
  /^[\s]*(Chapter|Episode|Part|Scene)\s+\d+.*$/im,
  /^[\s]*(序章|楔子|引子|终章|尾声|番外.*)$/m
];

export function detectChapterPattern(text) {
  if (!text) return [];
  const hits = [];
  for (const r of CHAPTER_REGEXES) {
    const flags = r.flags.includes('g') ? r.flags : `${r.flags}g`;
    const matches = text.match(new RegExp(r.source, flags));
    if (matches?.length) hits.push({ regex: r, count: matches.length });
  }
  return hits;
}
