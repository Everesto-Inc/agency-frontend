import { questionsLeftText } from './ChatPage';

describe('questionsLeftText', () => {
  it('counts down, says when the day is used up, and hides itself without a limit', () => {
    expect(questionsLeftText({ daily_question_limit: 20, questions_today: 8 })).toBe('12 of 20 questions left today.');
    expect(questionsLeftText({ daily_question_limit: 20, questions_today: 25 })).toBe("You've used today's 20 questions — new ones after 00:00 UTC.");
    expect(questionsLeftText({ daily_question_limit: 1, questions_today: 0 })).toBe('1 of 1 question left today.');
    expect(questionsLeftText({ daily_question_limit: null, questions_today: 3 })).toBeNull();
  });
});
