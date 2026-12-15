import { describe, expect, it } from 'vitest';
import {
  evaluateExercise,
  generateBounceSequence,
  LAB_EXERCISES,
} from '../../examples/exercises';

describe('Virtual Board Bounce & Lab Exercise Mode', () => {
  it('generates contact bounce sequences ending on the target bit', () => {
    const pressSeq = generateBounceSequence('1');
    expect(pressSeq.length).toBeGreaterThanOrEqual(3);
    expect(pressSeq[pressSeq.length - 1]).toBe('1');
    expect(pressSeq).toContain('0');

    const releaseSeq = generateBounceSequence('0');
    expect(releaseSeq.length).toBeGreaterThanOrEqual(3);
    expect(releaseSeq[releaseSeq.length - 1]).toBe('0');
    expect(releaseSeq).toContain('1');
  });

  it('rejects starter skeletons and passes 100% of test cases for all reference solutions', () => {
    expect(LAB_EXERCISES.length).toBeGreaterThanOrEqual(5);

    for (const ex of LAB_EXERCISES) {
      const starterRes = evaluateExercise(ex, [
        { id: 's1', name: ex.fileName, category: 'design', content: ex.starterCode },
      ]);
      expect(starterRes.allPassed).toBe(false);
      expect(starterRes.totalCount).toBe(ex.testCases.length);

      const solRes = evaluateExercise(ex, [
        { id: 'sol1', name: ex.fileName, category: 'design', content: ex.solutionCode },
      ]);
      expect(solRes.compileErrors).toHaveLength(0);
      expect(solRes.passedCount).toBe(ex.testCases.length);
      expect(solRes.allPassed).toBe(true);
    }
  });
});
