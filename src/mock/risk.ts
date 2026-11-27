/**
 * ============================================
 * 风险测评 mock 路由：/api/risk/*
 * ============================================
 * 与旧实现的差别：
 *  · 题目从 3 题扩到 8 题，覆盖页面已声明的 5 个维度
 *  · 画像按**实际提交的答案**算分，不再返回写死的 62 分
 *  · 初始状态为「未测评」，这样「设置页去测评 → 答题 → 看结果」这条链路能完整走通
 *
 * 分数口径（按页面渲染逻辑反推，不要随意改）：
 *  · dimension_scores 每个维度 0~3：页面用 `width: score / 3 * 100%` 画进度条，
 *    返回 0~100 会把进度条撑到 2000%
 *  · total_score 0~100：页面用 `total_score.toFixed(1)` 展示「综合风险得分」
 */

import type { MockRoute } from './index';

interface MockOption {
  text: string;
  value: string;
}

interface MockQuestion {
  id: string;
  question: string;
  /** 维度键，必须与页面的 dimensionLabels 对齐 */
  category: string;
  options: MockOption[];
}

const questions: MockQuestion[] = [
  {
    id: 'q1',
    question: '您计划把这笔钱投资多久？',
    category: 'investment_horizon',
    options: [
      { text: '3 个月以内，随时可能要用', value: 'a' },
      { text: '半年到 1 年', value: 'b' },
      { text: '1 到 3 年', value: 'c' },
      { text: '3 年以上，不急用', value: 'd' },
    ],
  },
  {
    id: 'q2',
    question: '如果投入 10 万元，您能接受的最大浮亏是多少？',
    category: 'drawdown_tolerance',
    options: [
      { text: '不能接受亏损，本金必须安全', value: 'a' },
      { text: '1 万元以内（10%）', value: 'b' },
      { text: '3 万元以内（30%）', value: 'c' },
      { text: '5 万元以上也能承受', value: 'd' },
    ],
  },
  {
    id: 'q3',
    question: '持仓出现 20% 回撤且持续一个月，您会怎么做？',
    category: 'drawdown_tolerance',
    options: [
      { text: '立刻全部卖出，避免继续亏损', value: 'a' },
      { text: '先卖出一半降低风险', value: 'b' },
      { text: '继续持有，等待回本', value: 'c' },
      { text: '逢低加仓，摊低成本', value: 'd' },
    ],
  },
  {
    id: 'q4',
    question: '您参与股票、基金投资有多少年了？',
    category: 'investment_experience',
    options: [
      { text: '从未接触过', value: 'a' },
      { text: '不到 1 年', value: 'b' },
      { text: '1 到 5 年', value: 'c' },
      { text: '5 年以上', value: 'd' },
    ],
  },
  {
    id: 'q5',
    question: '除货币基金外，您实际买过哪些品种？',
    category: 'investment_experience',
    options: [
      { text: '只买过货币基金和银行理财', value: 'a' },
      { text: '买过债券基金', value: 'b' },
      { text: '买过宽基 ETF 或混合基金', value: 'c' },
      { text: '买过行业 ETF、可转债等波动较大的品种', value: 'd' },
    ],
  },
  {
    id: 'q6',
    question: '您这次投资最想达到的目的是？',
    category: 'goal_orientation',
    options: [
      { text: '保住本金，比活期略高就行', value: 'a' },
      { text: '跑赢通胀，小幅增值', value: 'b' },
      { text: '获取较高收益，愿意承担波动', value: 'c' },
      { text: '追求资产快速增值，能接受大幅波动', value: 'd' },
    ],
  },
  {
    id: 'q7',
    question: '您对 ETF 的折溢价、跟踪误差了解多少？',
    category: 'knowledge_level',
    options: [
      { text: '完全不了解', value: 'a' },
      { text: '听过，但说不清具体含义', value: 'b' },
      { text: '大致了解，会看基本指标', value: 'c' },
      { text: '很熟悉，会据此做买卖决策', value: 'd' },
    ],
  },
  {
    id: 'q8',
    question: '未来 1 年，您的收入来源是否稳定？',
    category: 'investment_horizon',
    options: [
      { text: '不稳定，可能中断', value: 'a' },
      { text: '基本稳定，但结余有限', value: 'b' },
      { text: '稳定，有固定结余', value: 'c' },
      { text: '很稳定，且有其他资产储备', value: 'd' },
    ],
  },
];

const questionnaire = {
  id: 'risk-q-001',
  version: '2.0',
  questions,
  total_questions: questions.length,
};

interface MockProfile {
  risk_level: string;
  risk_label: string;
  total_score: number;
  dimension_scores: Record<string, number>;
  summary: string;
  created_at: string;
}

/** 是否已完成测评：初始为未测评，让「答题 → 出结果」这条链路可走 */
let profile: MockProfile | null = null;

/** 五个等级：与页面 .result-level-badge--* 的类名一一对应 */
const LEVELS: Array<{ max: number; level: string; label: string; summary: string }> = [
  {
    max: 25,
    level: 'conservative',
    label: '保守型',
    summary: '您对本金安全的要求很高，建议以货币基金、短债基金为主，权益类资产占比控制在 10% 以内。',
  },
  {
    max: 45,
    level: 'moderate',
    label: '稳健型',
    summary: '您能接受小幅波动，建议以债券基金和宽基 ETF 打底，权益类资产占比 20%~40%，优先选择红利低波等波动较小的品种。',
  },
  {
    max: 65,
    level: 'balanced',
    label: '平衡型',
    summary: '您能承受中等幅度回撤，建议股债均衡配置，权益类占比 40%~60%，可用宽基 ETF 作为核心仓位。',
  },
  {
    max: 85,
    level: 'aggressive',
    label: '进取型',
    summary: '您对波动的承受能力较强，可将权益类资产提升至 60%~80%，适当配置行业 ETF 增强收益弹性。',
  },
  {
    max: Infinity,
    level: 'very-aggressive',
    label: '激进型',
    summary: '您追求较高收益且能承受大幅回撤，可高比例配置权益类资产，但需注意行业集中度风险，建议保留一定现金仓位。',
  },
];

function nowText(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

/** 选项 a~d → 0~3 分 */
function optionScore(value: string): number {
  const index = 'abcd'.indexOf(String(value || '').toLowerCase());
  return index < 0 ? 1 : index;
}

function buildProfile(answers: Array<{ question_id: string; value: string }>): MockProfile {
  // 按维度归集得分
  const buckets: Record<string, number[]> = {};
  for (const question of questions) {
    const answer = answers.find((a) => a.question_id === question.id);
    const score = optionScore(answer?.value || 'b');
    if (!buckets[question.category]) buckets[question.category] = [];
    buckets[question.category].push(score);
  }

  const dimensionScores: Record<string, number> = {};
  for (const [key, scores] of Object.entries(buckets)) {
    const avg = scores.reduce((sum, s) => sum + s, 0) / scores.length;
    // 0~3 保留一位小数，与页面进度条口径一致
    dimensionScores[key] = Math.round(avg * 10) / 10;
  }

  const dimensions = Object.values(dimensionScores);
  const overall = dimensions.length ? dimensions.reduce((sum, s) => sum + s, 0) / dimensions.length : 0;
  const totalScore = Math.round((overall / 3) * 1000) / 10;
  const level = LEVELS.find((item) => totalScore <= item.max) || LEVELS[LEVELS.length - 1];

  return {
    risk_level: level.level,
    risk_label: level.label,
    total_score: totalScore,
    dimension_scores: dimensionScores,
    summary: level.summary,
    created_at: nowText(),
  };
}

export const riskRoutes: MockRoute[] = [
  {
    method: 'GET',
    pattern: /^\/api\/risk\/questionnaire$/,
    handler: () => questionnaire,
  },
  {
    method: 'POST',
    pattern: /^\/api\/risk\/submit$/,
    handler: ({ body }) => {
      const answers = ((body as any)?.answers || []) as Array<{ question_id: string; value: string }>;
      // 不做「必须答完」的校验：页面对失败分支的处理是直接读 res.profile，
      // 这里返回 null 会让结果页崩在 profile.risk_level 上。
      // 未作答的题按中性值计分，评测流程始终能走到结果页。
      profile = buildProfile(answers);
      return {
        success: true,
        message: `测评完成，您的风险等级为「${profile.risk_label}」`,
        profile,
      };
    },
  },
  {
    method: 'GET',
    pattern: /^\/api\/risk\/profile$/,
    handler: () => ({ has_profile: Boolean(profile), profile }),
  },
];
