<template>
  <div class="page">
    <div class="page__header flex-between">
      <div>
        <h1>小说转世界书</h1>
        <p>把长篇原文拆片抽取为角色、事件线、时间线、设定和物品轨迹，再注入当前卡的世界书。</p>
      </div>
      <div class="tabs">
        <button :class="['tabs__item', { active: tab === 'auto' }]" @click="tab = 'auto'">全自动</button>
        <button :class="['tabs__item', { active: tab === 'focused' }]" @click="tab = 'focused'">重点抽取</button>
        <button :class="['tabs__item', { active: tab === 'ide' }]" @click="tab = 'ide'">逐类调试</button>
      </div>
    </div>

    <div class="grid-2">
      <div>
        <section class="card mb-md">
          <div class="card__header"><h3>篇章配置</h3></div>
          <div class="card__body">
            <div class="grid-2">
              <div class="form-group">
                <label>小说名</label>
                <input class="input" v-model="config.novelName" placeholder="例如：某某传">
              </div>
              <div class="form-group">
                <label>篇章名</label>
                <input class="input" v-model="config.chapterName" placeholder="例如：第一卷 / 入门篇">
              </div>
            </div>
            <div class="grid-2">
              <div class="form-group">
                <label>原文主角名 <span class="badge badge--danger">必填</span></label>
                <input class="input" v-model="config.protagonistName" placeholder="用于处理 {{user}} 代入关系">
              </div>
              <div class="form-group">
                <label>玩家身份</label>
                <select class="select" v-model="config.userMode">
                  <option v-for="mode in PROTAGONIST_MODES" :key="mode.value" :value="mode.value">{{ mode.label }}</option>
                </select>
                <div class="hint">{{ currentModeDesc }}</div>
              </div>
            </div>
          </div>
        </section>

        <section class="card mb-md">
          <div class="card__header flex-between">
            <h3>小说原文</h3>
            <div class="flex-row">
              <button class="btn btn--secondary btn--sm" @click="importNovel">导入 txt/md</button>
              <button class="btn btn--ghost btn--sm" :disabled="!novelText" @click="clearNovel">清空</button>
            </div>
          </div>
          <div class="card__body">
            <textarea class="textarea novel-input" v-model="novelText" rows="14" placeholder="粘贴小说原文，或导入 txt/md 文件。"></textarea>
            <div class="stats-line">
              <span>{{ novelText.length.toLocaleString() }} 字符</span>
              <span>约 {{ estimatedTokens.toLocaleString() }} token</span>
              <span>预计 {{ effectiveChunks.length }} 片</span>
              <span>约 {{ totalCalls }} 次 AI 调用</span>
            </div>
          </div>
        </section>

        <section v-if="novelText.trim()" class="card mb-md">
          <div class="card__header"><h3>切片预览</h3></div>
          <div class="card__body">
            <div class="grid-3">
              <div class="form-group">
                <label>切片策略</label>
                <select class="select" v-model="config.chunkStrategy">
                  <option value="auto">智能：章节优先</option>
                  <option value="chapter">强制按章节</option>
                  <option value="words">强制按字数</option>
                </select>
              </div>
              <div class="form-group" v-if="config.chunkStrategy !== 'words'">
                <label>每片章节数</label>
                <input class="input" type="number" v-model.number="config.chaptersPerChunk" min="1" max="30">
              </div>
              <div class="form-group" v-if="config.chunkStrategy !== 'chapter'">
                <label>每片字数</label>
                <input class="input" type="number" v-model.number="config.wordsPerChunk" min="1000" step="1000">
              </div>
            </div>

            <div class="chunk-preview">
              <div class="flex-between">
                <span class="badge" :class="chunkInfo.strategy === 'chapter' ? 'badge--success' : 'badge--warning'">
                  {{ chunkInfo.strategy === 'chapter' ? '按章节切片' : '按字数切片' }}
                </span>
                <span v-if="chunkInfo.fallback" class="hint">未识别到稳定章节标题，已按字数切片。</span>
              </div>
              <div class="hint mt-sm">
                检测到 {{ chunkInfo.totalChapters || 0 }} 个章节标题，切成 {{ chunkInfo.chunks.length }} 片；
                当前范围会运行 {{ effectiveChunks.length }} 片，预计耗时 {{ formatTime(estimatedSeconds) }}。
              </div>
              <div v-if="novelText.length > 300000" class="warning-box mt-sm">
                原文超过 30 万字，建议先用范围限制跑一小段，确认效果后再全量处理。
              </div>
            </div>

            <div v-if="chunkInfo.chunks.length > 1" class="grid-2 mt-md">
              <div class="form-group">
                <label>从第几片开始</label>
                <input class="input" type="number" v-model.number="config.chapterRangeStart" min="1" :max="chunkInfo.chunks.length">
              </div>
              <div class="form-group">
                <label>跑到第几片（0=最后）</label>
                <input class="input" type="number" v-model.number="config.chapterRangeEnd" min="0" :max="chunkInfo.chunks.length">
              </div>
            </div>
          </div>
        </section>

        <section class="card mb-md">
          <details open>
            <summary class="card__header details-header"><h3>高级设置</h3></summary>
            <div class="card__body">
              <label class="toggle-label mb-md">
                <input type="checkbox" v-model="config.enableR2DoubleCheck">
                <span><strong>R1/R2 双跑</strong>：每类抽取两轮再合并，覆盖率更高，耗时约翻倍。</span>
              </label>
              <label class="toggle-label mb-md">
                <input type="checkbox" v-model="config.enableContinuationSummary">
                <span><strong>生成衔接摘要</strong>：把当前批次末尾状态写成常驻世界书条目，适合分批跑长篇。</span>
              </label>
              <label class="toggle-label mb-md">
                <input type="checkbox" v-model="config.enableSelfCheck">
                <span><strong>每类完成后 AI 自检</strong>：自动修正章节号缺失、抽象标签和八股表达。</span>
              </label>

              <div class="world-prefs">
                <div class="grid-3">
                  <div class="form-group">
                    <label>默认深度</label>
                    <input class="input" type="number" v-model.number="config.worldPrefs.defaultDepth" min="0" max="10">
                  </div>
                  <div class="form-group">
                    <label>触发概率</label>
                    <input class="input" type="number" v-model.number="config.worldPrefs.probability" min="0" max="100">
                  </div>
                  <div class="form-group">
                    <label>插入顺序</label>
                    <input class="input" type="number" v-model.number="config.worldPrefs.insertionOrder">
                  </div>
                </div>
                <div class="grid-2">
                  <div class="form-group">
                    <label>内容最大长度（0=不限）</label>
                    <input class="input" type="number" v-model.number="config.worldPrefs.maxContentLength" min="0" step="100">
                  </div>
                  <div class="form-group">
                    <label>独立扫描深度</label>
                    <input class="input" type="number" v-model.number="config.worldPrefs.scanDepth" placeholder="留空=跟随全局">
                  </div>
                </div>
              </div>
            </div>
          </details>
        </section>

        <section class="card">
          <div class="card__body">
            <div v-if="tab === 'auto'">
              <p class="hint mb-md">一键运行五类抽取，完成后自动合并、评分并生成待注入预览。</p>
              <button class="btn btn--primary btn--lg full-width" :disabled="!canStart" @click="startAuto">
                {{ running ? '抽取中...' : '开始全自动抽取' }}
              </button>
            </div>

            <div v-if="tab === 'focused'">
              <p class="hint mb-md">只跑选中的类型，适合补做某一块或节省 token。</p>
              <div class="type-list">
                <label v-for="type in EXTRACTION_TYPES" :key="type.key" class="toggle-label type-row">
                  <input type="checkbox" :value="type.key" v-model="config.selectedTypes">
                  <strong>{{ type.label }}</strong>
                  <span class="hint">{{ type.desc }}</span>
                </label>
              </div>
              <button class="btn btn--primary btn--lg full-width mt-md"
                :disabled="!canStart || config.selectedTypes.length === 0"
                @click="startFocused">
                {{ running ? '抽取中...' : `抽取选中的 ${config.selectedTypes.length} 类` }}
              </button>
            </div>

            <div v-if="tab === 'ide'">
              <p class="hint mb-md">逐类单独运行，方便观察某个 prompt 的质量。</p>
              <div v-for="type in EXTRACTION_TYPES" :key="type.key" class="ide-step">
                <div class="flex-between">
                  <div>
                    <strong>{{ type.label }}</strong>
                    <span class="hint ml-sm">{{ getStepStatus(type.key) }}</span>
                  </div>
                  <button class="btn btn--primary btn--sm" :disabled="!canStart || progress[type.key]?.running" @click="runSingleType(type.key)">
                    {{ getResultCount(type.key) ? '重新抽取' : '开始抽取' }}
                  </button>
                </div>
                <div v-if="progress[type.key]?.total" class="ide-step__progress">
                  <div class="ide-step__bar" :style="{ width: getPercent(type.key) + '%' }"></div>
                </div>
              </div>
            </div>

            <button v-if="running" class="btn btn--danger btn--sm full-width mt-md" @click="stopExtraction">
              停止当前任务
            </button>
            <div v-if="!apiStore.isConfigured" class="warning-box mt-md">需要先在 API 设置里配置至少一个可用模型。</div>
          </div>
        </section>
      </div>

      <div>
        <section v-if="running || hasAnyResult || logs.length" class="card mb-md">
          <div class="card__header flex-between">
            <h3>进度</h3>
            <span class="hint">{{ overallProgress }}</span>
          </div>
          <div class="card__body">
            <div class="progress-tree">
              <div v-for="type in EXTRACTION_TYPES" :key="type.key" class="progress-tree__sub"
                :class="{ active: progress[type.key]?.running, done: isTypeDone(type.key) }">
                <span>{{ type.label }}</span>
                <span class="hint">{{ progress[type.key]?.done || 0 }} / {{ progress[type.key]?.total || 0 }} 片，{{ getResultCount(type.key) }} 项</span>
              </div>
              <div class="progress-tree__sub" :class="{ done: !!extraction.continuation_summary }">
                <span>衔接摘要</span>
                <span class="hint">{{ extraction.continuation_summary ? '已生成' : '等待' }}</span>
              </div>
            </div>

            <div v-if="logs.length" class="log-list mt-md">
              <div v-for="(log, index) in logs.slice(-8)" :key="index" :class="['log-row', `log-row--${log.type}`]">
                <span class="log-time">{{ log.time }}</span>
                <span>{{ log.message }}</span>
              </div>
            </div>
          </div>
        </section>

        <section v-if="hasAnyResult" class="card mb-md">
          <div class="card__header flex-between">
            <h3>质量评分</h3>
            <span class="quality-score" :class="getScoreClass()">{{ qualitySummary.score }} / 100</span>
          </div>
          <div class="card__body">
            <ul class="quality-list">
              <li v-for="(suggestion, index) in qualitySummary.suggestions" :key="index">{{ suggestion }}</li>
            </ul>
            <button v-if="!running" class="btn btn--secondary btn--sm mt-md" :disabled="selfChecking" @click="runAiSelfCheckAll">
              {{ selfChecking ? '自检中...' : '一键 AI 自检全部结果' }}
            </button>
          </div>
        </section>

        <section class="card">
          <div class="card__header flex-between">
            <h3>注入预览（{{ previewEntries.length }}）</h3>
            <div v-if="previewEntries.length" class="flex-row">
              <button class="btn btn--ghost btn--sm" @click="selectAllPreview(true)">全选</button>
              <button class="btn btn--ghost btn--sm" @click="selectAllPreview(false)">全不选</button>
              <button class="btn btn--secondary btn--sm" @click="exportPreview">导出 JSON</button>
              <button class="btn btn--secondary btn--sm" @click="importPreview">导入 JSON</button>
              <button class="btn btn--primary btn--sm" :disabled="selectedPreviewCount === 0" @click="injectSelected">
                注入 {{ selectedPreviewCount }} 条
              </button>
            </div>
          </div>
          <div class="card__body preview-body">
            <div v-if="!previewEntries.length" class="empty-state">
              <div class="empty-state__title">等待抽取结果</div>
              <div class="empty-state__desc">填好配置并运行后，这里会出现可编辑的世界书条目。</div>
            </div>
            <WorldEntryCard v-for="(entry, index) in previewEntries" :key="entry._previewId || index"
              :entry="entry"
              mode="preview"
              :expanded="previewExpanded.has(index)"
              :selected="entry._selected !== false"
              @toggle-expand="togglePreviewExpand(index)"
              @toggle-select="entry._selected = entry._selected === false"
              @delete="removePreview(index)" />
          </div>
        </section>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, reactive, computed, watch, onMounted } from 'vue';
import { useCardStore } from '../stores/card.js';
import { useApiStore } from '../stores/api.js';
import { useAppStore } from '../stores/app.js';
import { chatForJsonArray } from '../utils/json-repair.js';
import WorldEntryCard from '../components/WorldEntryCard.vue';
import {
  EXTRACTION_TYPES,
  PROTAGONIST_MODES,
  WRITING_RULES_BASE,
  buildProtagonistRule,
  EXTRACT_CHARACTER_PROMPT,
  EXTRACT_EVENTLINE_PROMPT,
  EXTRACT_TIMELINE_PROMPT,
  EXTRACT_SETTING_PROMPT,
  EXTRACT_ITEM_TRAJECTORY_PROMPT,
  R2_OFFSET_PROMPT,
  CONTINUATION_SUMMARY_PROMPT
} from '../utils/novel-extract-rules.js';
import {
  emptyExtraction,
  emptyExtractConfig,
  emptyWorldPrefs,
  chunkNovel,
  extractionToWorldEntries,
  normalizeExtractionArray,
  estimateTotalCalls,
  estimateTotalTime,
  estimateTokens
} from '../utils/novel-extract-format.js';
import {
  aiSelfCheckExtraction,
  mergeR1R2,
  mergeSameNameByAI,
  summarizeExtractionQuality
} from '../utils/novel-extract-checker.js';

const cardStore = useCardStore();
const apiStore = useApiStore();
const appStore = useAppStore();

const tab = ref('auto');
const novelText = ref('');
const config = reactive(emptyExtractConfig());
const running = ref(false);
const stopFlag = ref(false);
const selfChecking = ref(false);
const extraction = reactive(emptyExtraction());
const previewEntries = ref([]);
const previewExpanded = ref(new Set());
const logs = ref([]);

const progress = reactive({
  character: { done: 0, total: 0, running: false },
  eventline: { done: 0, total: 0, running: false },
  timeline: { done: 0, total: 0, running: false },
  setting: { done: 0, total: 0, running: false },
  item_trajectory: { done: 0, total: 0, running: false }
});

const TYPE_PROMPT_MAP = {
  character: EXTRACT_CHARACTER_PROMPT,
  eventline: EXTRACT_EVENTLINE_PROMPT,
  timeline: EXTRACT_TIMELINE_PROMPT,
  setting: EXTRACT_SETTING_PROMPT,
  item_trajectory: EXTRACT_ITEM_TRAJECTORY_PROMPT
};

const TYPE_RESULT_KEY = {
  character: 'characters',
  eventline: 'eventlines',
  timeline: 'timeline',
  setting: 'settings',
  item_trajectory: 'item_trajectories'
};

const currentModeDesc = computed(() => PROTAGONIST_MODES.find(mode => mode.value === config.userMode)?.desc || '');

const chunkInfo = computed(() => {
  if (!novelText.value.trim()) return { strategy: 'words', chunks: [], totalChapters: 0, fallback: false };
  return chunkNovel(novelText.value, {
    strategy: config.chunkStrategy,
    chaptersPerChunk: config.chaptersPerChunk,
    wordsPerChunk: config.wordsPerChunk
  });
});

const effectiveChunks = computed(() => {
  const chunks = chunkInfo.value.chunks;
  const start = Math.max(0, (Number(config.chapterRangeStart) || 1) - 1);
  const end = Number(config.chapterRangeEnd) > 0 ? Math.min(Number(config.chapterRangeEnd), chunks.length) : chunks.length;
  return chunks.slice(start, Math.max(start, end));
});

const totalCalls = computed(() => {
  const selectedCount = Array.isArray(config.selectedTypes) ? config.selectedTypes.length : EXTRACTION_TYPES.length;
  const base = estimateTotalCalls(effectiveChunks.value.length, config.selectedTypes, config.enableR2DoubleCheck, config.enableContinuationSummary);
  return base + (config.enableSelfCheck ? selectedCount : 0);
});

const estimatedSeconds = computed(() => estimateTotalTime(totalCalls.value));
const estimatedTokens = computed(() => estimateTokens(novelText.value));

const canStart = computed(() => {
  return !running.value
    && novelText.value.trim().length > 0
    && config.protagonistName.trim().length > 0
    && effectiveChunks.value.length > 0
    && apiStore.isConfigured;
});

const hasAnyResult = computed(() => {
  return extraction.characters.length > 0
    || extraction.eventlines.length > 0
    || extraction.timeline.length > 0
    || extraction.settings.length > 0
    || extraction.item_trajectories.length > 0
    || !!extraction.continuation_summary;
});

const overallProgress = computed(() => {
  let done = 0;
  let total = 0;
  for (const type of EXTRACTION_TYPES) {
    done += progress[type.key].done;
    total += progress[type.key].total;
  }
  return total ? `${done} / ${total} 片` : '待开始';
});

const qualitySummary = computed(() => summarizeExtractionQuality(extraction));
const selectedPreviewCount = computed(() => previewEntries.value.filter(entry => entry._selected !== false).length);

const STORAGE_KEY = 'cf_novel_extract_state_v2';
const PREVIEW_DEFAULT_EXTENSIONS = {
  position: 0,
  depth: 4,
  scan_depth: null,
  probability: 100,
  useProbability: true,
  selectiveLogic: 0,
  group: '',
  group_weight: 100,
  exclude_recursion: true,
  prevent_recursion: false,
  match_whole_words: null,
  case_sensitive: null,
  role: 0,
  sticky: null,
  cooldown: null,
  delay: null,
  ignore_budget: false
};
const POSITION_BY_INDEX = [
  'before_char',
  'after_char',
  'before_example',
  'after_example',
  'before_author',
  'after_author',
  'atDepth_system',
  'atDepth_user',
  'atDepth_ai'
];

watch([novelText, config, extraction, previewEntries], saveState, { deep: true });

onMounted(loadState);

function importNovel() {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = '.txt,.text,.md';
  input.onchange = async event => {
    const file = event.target.files?.[0];
    if (!file) return;
    novelText.value = await file.text();
    log('success', `已导入 ${file.name}，${novelText.value.length.toLocaleString()} 字符`);
  };
  input.click();
}

function clearNovel() {
  novelText.value = '';
  log('info', '已清空原文');
}

function saveState() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({
      novelText: novelText.value,
      config: JSON.parse(JSON.stringify(config)),
      extraction: JSON.parse(JSON.stringify(extraction)),
      previewEntries: previewEntries.value
    }));
  } catch {}
}

function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return;
    const state = JSON.parse(raw);
    if (state.config) {
      Object.assign(config, state.config);
      config.worldPrefs = { ...emptyWorldPrefs(), ...(state.config.worldPrefs || {}) };
    }
    if (state.novelText) novelText.value = state.novelText;
    if (state.extraction) Object.assign(extraction, emptyExtraction(), state.extraction);
    if (Array.isArray(state.previewEntries)) {
      previewEntries.value = state.previewEntries.map((entry, index) => normalizePreviewEntry(entry, index, 'saved'));
    }
    else rebuildPreview();
  } catch {
    log('warn', '读取小说提取草稿失败，已跳过。');
  }
}

function formatTime(seconds) {
  if (seconds < 60) return `${seconds} 秒`;
  if (seconds < 3600) return `${Math.round(seconds / 60)} 分钟`;
  return `${(seconds / 3600).toFixed(1)} 小时`;
}

function getStepStatus(typeKey) {
  const p = progress[typeKey];
  if (p.running) return `进行中 ${p.done}/${p.total}`;
  if (p.total && p.done >= p.total) return `已完成，${getResultCount(typeKey)} 项`;
  if (p.done > 0) return `部分完成 ${p.done}/${p.total}`;
  return '未开始';
}

function getResultCount(typeKey) {
  return extraction[TYPE_RESULT_KEY[typeKey]]?.length || 0;
}

function getPercent(typeKey) {
  const p = progress[typeKey];
  return p.total ? Math.round((p.done / p.total) * 100) : 0;
}

function isTypeDone(typeKey) {
  const p = progress[typeKey];
  return p.total > 0 && p.done >= p.total && !p.running;
}

function getScoreClass() {
  const score = qualitySummary.value.score;
  if (score >= 80) return 'quality-score--good';
  if (score >= 60) return 'quality-score--mid';
  return 'quality-score--bad';
}

async function runChunkExtract(chunk, type, withR2 = false) {
  const system = [
    '你是 SillyTavern 写卡专家，擅长把小说文本提炼成可触发、可复用的世界书条目。',
    WRITING_RULES_BASE,
    buildProtagonistRule(config.userMode, config.protagonistName)
  ].join('\n\n');

  const user = [
    TYPE_PROMPT_MAP[type],
    withR2 ? R2_OFFSET_PROMPT : '',
    `## 小说原文片段\n\n${chunk}`
  ].filter(Boolean).join('\n\n');

  const result = await chatForJsonArray(apiStore, [
    { role: 'system', content: system },
    { role: 'user', content: user }
  ], {
    temperature: withR2 ? 0.75 : 0.65,
    maxTokens: apiStore.getModelMaxTokens(apiStore.activeProvider?.model)
  });

  return normalizeExtractionArray(result, type);
}

async function runTypeForAllChunks(type) {
  const chunks = effectiveChunks.value;
  progress[type].running = true;
  progress[type].total = chunks.length;
  progress[type].done = 0;
  log('info', `开始抽取 ${getTypeLabel(type)}，共 ${chunks.length} 片。`);

  const r1Results = [];
  for (let i = 0; i < chunks.length; i++) {
    if (stopFlag.value) break;
    try {
      const items = await runChunkExtract(chunks[i], type, false);
      r1Results.push(...items);
      log('success', `${getTypeLabel(type)} 第 ${i + 1}/${chunks.length} 片完成，得到 ${items.length} 项。`);
    } catch (error) {
      log('error', `${getTypeLabel(type)} 第 ${i + 1} 片失败：${error.message}`);
      appStore.toastWarning(`${getTypeLabel(type)} 第 ${i + 1} 片失败`);
    }
    progress[type].done = i + 1;
    if (i < chunks.length - 1 && !stopFlag.value) await sleep(13000);
  }

  let finalResults = r1Results;

  if (!stopFlag.value && finalResults.length > 1) {
    log('info', `${getTypeLabel(type)} 正在合并跨切片同名条目。`);
    finalResults = await mergeSameNameByAI(apiStore, finalResults, type);
  }

  if (config.enableR2DoubleCheck && !stopFlag.value) {
    const r2Results = [];
    progress[type].done = 0;
    log('info', `${getTypeLabel(type)} 开始 R2 补漏。`);
    for (let i = 0; i < chunks.length; i++) {
      if (stopFlag.value) break;
      try {
        const items = await runChunkExtract(chunks[i], type, true);
        r2Results.push(...items);
      } catch (error) {
        log('warn', `${getTypeLabel(type)} R2 第 ${i + 1} 片失败：${error.message}`);
      }
      progress[type].done = i + 1;
      if (i < chunks.length - 1 && !stopFlag.value) await sleep(13000);
    }
    const mergedR2 = r2Results.length > 1 ? await mergeSameNameByAI(apiStore, r2Results, type) : r2Results;
    finalResults = await mergeR1R2(apiStore, finalResults, mergedR2, type);
  }

  if (config.enableSelfCheck && !stopFlag.value && finalResults.length) {
    log('info', `${getTypeLabel(type)} 正在 AI 自检。`);
    finalResults = await aiSelfCheckExtraction(apiStore, finalResults, type);
  }

  extraction[TYPE_RESULT_KEY[type]] = finalResults;
  progress[type].running = false;
  rebuildPreview();
}

async function startAuto() {
  config.selectedTypes = EXTRACTION_TYPES.map(type => type.key);
  await runTypes(config.selectedTypes);
}

async function startFocused() {
  await runTypes(config.selectedTypes);
}

async function runSingleType(type) {
  await runTypes([type], { skipContinuation: true });
}

async function runTypes(types, opts = {}) {
  if (!canStart.value || !types.length) return;
  running.value = true;
  stopFlag.value = false;
  logs.value = [];

  try {
    for (const type of types) {
      if (stopFlag.value) break;
      await runTypeForAllChunks(type);
    }

    if (!opts.skipContinuation && config.enableContinuationSummary && !stopFlag.value) {
      await generateContinuationSummary();
    }

    rebuildPreview();
    if (stopFlag.value) {
      appStore.toastInfo('已停止抽取');
      log('warn', '任务已停止。');
    } else {
      appStore.toastSuccess('小说抽取完成');
      log('success', '全部抽取流程完成。');
    }
  } catch (error) {
    appStore.toastError(`抽取失败：${error.message}`);
    log('error', `抽取失败：${error.message}`);
  } finally {
    running.value = false;
    stopFlag.value = false;
    for (const type of EXTRACTION_TYPES) progress[type.key].running = false;
  }
}

async function generateContinuationSummary() {
  if (!hasAnyResult.value) return;
  log('info', '正在生成跨篇章衔接摘要。');
  const prompt = `${CONTINUATION_SUMMARY_PROMPT}\n\n## 当前篇章名\n${config.chapterName || config.novelName || '未命名篇章'}\n\n## 当前抽取结果\n${JSON.stringify(extraction, null, 2)}`;
  try {
    const result = await apiStore.chat([
      { role: 'system', content: '你是长篇小说状态整理助手，只输出 JSON 对象。' },
      { role: 'user', content: prompt }
    ], {
      temperature: 0.3,
      maxTokens: Math.min(4096, apiStore.getModelMaxTokens(apiStore.activeProvider?.model))
    });
    extraction.continuation_summary = parseJsonObject(result);
    log('success', '衔接摘要已生成。');
  } catch (error) {
    log('warn', `衔接摘要生成失败：${error.message}`);
  }
}

function stopExtraction() {
  stopFlag.value = true;
  log('warn', '收到停止信号，将在当前请求结束后停止。');
}

async function runAiSelfCheckAll() {
  if (!apiStore.isConfigured) return;
  selfChecking.value = true;
  try {
    for (const type of EXTRACTION_TYPES) {
      const key = TYPE_RESULT_KEY[type.key];
      if (!extraction[key]?.length) continue;
      extraction[key] = await aiSelfCheckExtraction(apiStore, extraction[key], type.key);
      log('success', `${type.label} 自检完成。`);
      await sleep(13000);
    }
    rebuildPreview();
    appStore.toastSuccess('AI 自检完成');
  } catch (error) {
    appStore.toastError(`自检失败：${error.message}`);
  } finally {
    selfChecking.value = false;
  }
}

function rebuildPreview() {
  const entries = extractionToWorldEntries(extraction, config).map((entry, index) => ({
    ...entry,
    _selected: true,
    _previewId: `${Date.now()}_${index}`
  }));
  previewEntries.value = entries.map((entry, index) => normalizePreviewEntry(entry, index, 'build'));
}

function togglePreviewExpand(index) {
  const next = new Set(previewExpanded.value);
  if (next.has(index)) next.delete(index);
  else next.add(index);
  previewExpanded.value = next;
}

function selectAllPreview(value) {
  for (const entry of previewEntries.value) entry._selected = value;
}

function removePreview(index) {
  previewEntries.value.splice(index, 1);
}

function injectSelected() {
  const selected = previewEntries.value.filter(entry => entry._selected !== false);
  if (!selected.length) return;

  for (const entry of selected) {
    const clone = normalizePreviewEntry(JSON.parse(JSON.stringify(entry)), 0, 'inject');
    delete clone._selected;
    delete clone._previewId;
    cardStore.addWorldEntry(clone);
  }

  previewEntries.value = previewEntries.value.filter(entry => entry._selected === false);
  cardStore.markDirty();
  appStore.toastSuccess(`已注入 ${selected.length} 条世界书`);
}

function exportPreview() {
  const entries = previewEntries.value.map(entry => {
    const clone = JSON.parse(JSON.stringify(entry));
    delete clone._selected;
    delete clone._previewId;
    return clone;
  });
  const blob = new Blob([JSON.stringify({ name: config.novelName || '小说世界书', entries }, null, 2)], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `${config.novelName || 'novel-worldbook'}.json`;
  link.click();
  URL.revokeObjectURL(url);
}

function importPreview() {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = '.json';
  input.onchange = async event => {
    const file = event.target.files?.[0];
    if (!file) return;
    try {
      const data = JSON.parse(await file.text());
      const entries = extractPreviewEntries(data);
      previewEntries.value = entries.map((entry, index) => normalizePreviewEntry(entry, index, 'import'));
      log('success', `已导入 ${previewEntries.value.length} 条预览世界书。`);
    } catch (error) {
      appStore.toastError(`导入失败：${error.message}`);
    }
  };
  input.click();
}

function normalizePreviewEntry(entry, index = 0, prefix = 'preview') {
  const source = entry && typeof entry === 'object' ? entry : {};
  let position = source.position;
  if (typeof position === 'number') position = POSITION_BY_INDEX[position] || 'before_char';

  return {
    ...source,
    keys: asArray(source.keys ?? source.key),
    secondary_keys: asArray(source.secondary_keys ?? source.keysecondary),
    comment: source.comment || '',
    content: source.content || '',
    enabled: source.enabled ?? !source.disable,
    constant: !!source.constant,
    selective: !!source.selective,
    position: position || 'before_char',
    insertion_order: Number.isFinite(Number(source.insertion_order)) ? Number(source.insertion_order) : 100,
    use_regex: !!source.use_regex,
    extensions: {
      ...PREVIEW_DEFAULT_EXTENSIONS,
      ...(source.extensions && typeof source.extensions === 'object' ? source.extensions : {})
    },
    _selected: source._selected ?? true,
    _previewId: source._previewId || `${prefix}_${Date.now()}_${index}`
  };
}

function extractPreviewEntries(data) {
  if (Array.isArray(data)) return data;
  const candidates = [
    data?.entries,
    data?.character_book?.entries,
    data?.data?.character_book?.entries
  ];
  for (const candidate of candidates) {
    if (Array.isArray(candidate)) return candidate;
    if (candidate && typeof candidate === 'object') return Object.values(candidate);
  }
  return [];
}

function asArray(value) {
  if (Array.isArray(value)) return value.map(v => String(v || '').trim()).filter(Boolean);
  if (typeof value === 'string') return value.split(/[,，]/).map(v => v.trim()).filter(Boolean);
  if (value === null || value === undefined) return [];
  return [String(value).trim()].filter(Boolean);
}

function getTypeLabel(typeKey) {
  return EXTRACTION_TYPES.find(type => type.key === typeKey)?.label || typeKey;
}

function parseJsonObject(raw) {
  const text = String(raw || '').replace(/```(?:json)?/gi, '').replace(/```/g, '');
  const match = text.match(/\{[\s\S]*\}/);
  if (!match) throw new Error('未找到 JSON 对象');
  return JSON.parse(match[0].replace(/,\s*([}\]])/g, '$1'));
}

function log(type, message) {
  logs.value.push({
    type,
    message,
    time: new Date().toLocaleTimeString('zh-CN', { hour12: false })
  });
}

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}
</script>

<style scoped>
.tabs {
  display: flex;
  gap: 6px;
}

.tabs__item {
  padding: 8px 14px;
  border: 1px solid var(--cf-border);
  border-radius: var(--cf-radius-sm);
  background: var(--cf-bg-secondary);
  color: var(--cf-text-secondary);
  cursor: pointer;
}

.tabs__item.active {
  border-color: var(--cf-accent);
  color: var(--cf-accent);
}

.details-header {
  cursor: pointer;
  list-style: none;
}

.novel-input {
  min-height: 260px;
}

.stats-line {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 8px;
  color: var(--cf-text-muted);
  font-size: 12px;
}

.stats-line span {
  padding: 3px 8px;
  border-radius: var(--cf-radius-sm);
  background: var(--cf-bg-tertiary);
}

.chunk-preview,
.world-prefs,
.log-list {
  background: var(--cf-bg-tertiary);
  border-radius: var(--cf-radius-sm);
  padding: 12px;
}

.warning-box {
  background: rgba(251, 191, 36, 0.1);
  border: 1px solid rgba(251, 191, 36, 0.3);
  color: var(--cf-warning);
  padding: 8px 10px;
  border-radius: var(--cf-radius-sm);
  font-size: 12px;
}

.toggle-label {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  color: var(--cf-text-secondary);
  font-size: 13px;
  cursor: pointer;
}

.toggle-label input {
  margin-top: 2px;
  accent-color: var(--cf-accent);
}

.type-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.type-row {
  padding: 8px;
  border-radius: var(--cf-radius-sm);
  background: var(--cf-bg-tertiary);
}

.ide-step {
  padding: 12px;
  background: var(--cf-bg-tertiary);
  border-radius: var(--cf-radius-sm);
  margin-bottom: 8px;
}

.ide-step__progress {
  height: 4px;
  background: var(--cf-bg-secondary);
  border-radius: 2px;
  margin-top: 8px;
  overflow: hidden;
}

.ide-step__bar {
  height: 100%;
  background: var(--cf-accent);
  transition: width 0.3s;
}

.progress-tree__sub {
  display: flex;
  justify-content: space-between;
  gap: 8px;
  padding: 7px 0;
  border-bottom: 1px solid var(--cf-border);
  color: var(--cf-text-secondary);
  font-size: 13px;
}

.progress-tree__sub:last-child {
  border-bottom: 0;
}

.progress-tree__sub.active {
  color: var(--cf-info);
}

.progress-tree__sub.done {
  color: var(--cf-success);
}

.log-row {
  display: flex;
  gap: 8px;
  padding: 4px 0;
  color: var(--cf-text-secondary);
  font-size: 12px;
}

.log-row--error {
  color: var(--cf-danger);
}

.log-row--warn {
  color: var(--cf-warning);
}

.log-row--success {
  color: var(--cf-success);
}

.log-time {
  flex: 0 0 72px;
  color: var(--cf-text-muted);
  font-family: var(--cf-font-mono);
}

.quality-score {
  padding: 4px 10px;
  border-radius: var(--cf-radius-sm);
  font-weight: 600;
}

.quality-score--good {
  color: var(--cf-success);
  background: rgba(74, 222, 128, 0.1);
}

.quality-score--mid {
  color: var(--cf-warning);
  background: rgba(251, 191, 36, 0.1);
}

.quality-score--bad {
  color: var(--cf-danger);
  background: rgba(248, 113, 113, 0.1);
}

.quality-list {
  margin: 0;
  padding-left: 18px;
  color: var(--cf-text-secondary);
  font-size: 13px;
}

.preview-body {
  overflow-y: auto;
  max-height: calc(100vh - 190px);
}

.full-width {
  width: 100%;
}

.flex-row {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.ml-sm {
  margin-left: var(--cf-gap-sm);
}

.mt-sm {
  margin-top: var(--cf-gap-sm);
}

.mt-md {
  margin-top: var(--cf-gap-md);
}

.mb-md {
  margin-bottom: var(--cf-gap-md);
}
</style>
