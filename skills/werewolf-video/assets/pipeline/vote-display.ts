export interface NormalizedVoter {
  seat: number;
  weight: number | null;
  isSheriff: boolean;
  nonDefaultWeight: boolean;
}

export interface NormalizedVoteRow {
  target: number;
  weight: number;
  voters: NormalizedVoter[];
  bonusVotes?: { source: 'crow'; weight: number }[];
  isTop: boolean;
}

export interface NormalizedVoteResult {
  kind: 'exile' | 'sheriff';
  round: number;
  isRunoff: boolean;
  sheriff: number | null;
  outcome: string | null;
  conclusion: string;
  rows: NormalizedVoteRow[];
  abstain: number[];
  hasDetails: boolean;
  totalWeight: number;
  topWeight: number;
  isTie: boolean;
  allAbstained: boolean;
  compact: boolean;
}

const isPositiveInt = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 1;
const isFiniteNonNeg = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0;

/**
 * 统一规范化 vote.result 载荷，直接消费引擎已换算的票重与当轮警长，并兼容缺少明细的旧载荷。
 */
export function normalizeVoteResult(payload: Record<string, unknown> | undefined | null, fallbackText = ''): NormalizedVoteResult {
  const p = payload && typeof payload === 'object' ? payload : {};
  const kind: 'exile' | 'sheriff' = p.kind === 'sheriff' ? 'sheriff' : 'exile';
  const round = isPositiveInt(p.round) ? p.round : 1;
  const sheriff = isPositiveInt(p.sheriff) ? p.sheriff : null;
  const outcome = typeof p.outcome === 'string' && p.outcome.trim() ? p.outcome.trim() : null;
  const conclusion = typeof p.conclusion === 'string' && p.conclusion.trim() ? p.conclusion.trim() : fallbackText;

  const rawRows = Array.isArray(p.rows) ? p.rows : null;
  const rawBallots = Array.isArray(p.ballots) ? p.ballots : null;
  const rawAbstain = Array.isArray(p.abstain) ? p.abstain : null;
  const bonusVotes = (Array.isArray(p.bonusVotes) ? p.bonusVotes : []).flatMap((item) => {
    if (!item || typeof item !== 'object') return [];
    const bonus = item as Record<string, unknown>;
    return bonus.source === 'crow' && isPositiveInt(bonus.target) && isFiniteNonNeg(bonus.weight) && bonus.weight > 0
      ? [{ source: 'crow' as const, target: bonus.target, weight: bonus.weight }] : [];
  });
  const hasDetails = rawRows !== null;

  const ballotWeightByVoter = new Map<number, number>();
  if (rawBallots) {
    for (const b of rawBallots) {
      if (b && typeof b === 'object') {
        const rec = b as Record<string, unknown>;
        if (isPositiveInt(rec.voter) && isFiniteNonNeg(rec.weight)) {
          ballotWeightByVoter.set(rec.voter, rec.weight);
        }
      }
    }
  }

  const parsedRows: { target: number; weight: number; voters: NormalizedVoter[]; bonusVotes?: { source: 'crow'; weight: number }[] }[] = [];
  if (rawRows) {
    for (const r of rawRows) {
      if (!r || typeof r !== 'object') continue;
      const rec = r as Record<string, unknown>;
      if (!isPositiveInt(rec.target)) continue;
      const voterNums = Array.isArray(rec.voters)
        ? [...new Set(rec.voters.filter(isPositiveInt))].sort((a, b) => a - b)
        : [];
      const rowWeight = isFiniteNonNeg(rec.weight) ? rec.weight : voterNums.length;
      const rowBonuses = bonusVotes.filter((bonus) => bonus.target === rec.target).map(({ source, weight }) => ({ source, weight }));
      const voters: NormalizedVoter[] = voterNums.map((seat) => {
        const w = ballotWeightByVoter.get(seat) ?? (!rowBonuses.length && voterNums.length === 1 && isFiniteNonNeg(rec.weight) ? rec.weight : null);
        const isSheriff = sheriff !== null && sheriff === seat;
        return {
          seat,
          weight: w,
          isSheriff,
          nonDefaultWeight: w !== null && Math.abs(w - 1) > 1e-6,
        };
      });
      parsedRows.push({ target: rec.target, weight: rowWeight, voters, ...(rowBonuses.length ? { bonusVotes: rowBonuses } : {}) });
    }
  }

  parsedRows.sort((a, b) => b.weight - a.weight || a.target - b.target);
  const topWeight = parsedRows[0]?.weight ?? 0;
  const totalWeight = parsedRows.reduce((sum, r) => sum + r.weight, 0);
  const rows: NormalizedVoteRow[] = parsedRows.map((r) => ({
    ...r,
    isTop: topWeight > 0 && Math.abs(r.weight - topWeight) < 1e-6,
  }));

  const abstain = rawAbstain ? [...new Set(rawAbstain.filter(isPositiveInt))].sort((a, b) => a - b) : [];
  const topCount = rows.filter((r) => r.isTop).length;
  const isTie = outcome === 'pk' || (topWeight > 0 && topCount > 1);
  const allAbstained = hasDetails && rows.length === 0 && (abstain.length > 0 || (rawBallots?.length ?? 0) > 0);

  return {
    kind,
    round,
    isRunoff: round > 1,
    sheriff,
    outcome,
    conclusion,
    rows,
    abstain,
    hasDetails,
    totalWeight,
    topWeight,
    isTie,
    allAbstained,
    compact: rows.length > 4,
  };
}
