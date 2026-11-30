import { ApiError } from '@/api/errors';
import {
  ageOn, birthError, emptyDraft, fieldErrors, greetingFor, guessCountry, latestBirthDate, nameError, passwordStrength,
  toProfileFields, validateProfile, type Draft,
} from './profile';

const TODAY = new Date('2026-11-30T12:00:00Z');
const ok: Draft = { ...emptyDraft(), first_name: 'Jacer', last_name: 'Khadka', date_of_birth: '1996-04-12', occupation: 'software_it' };

describe('profile rules (mirror of the server)', () => {
  it('names: letters of any script, no digits or symbols', () => {
    for (const n of ['José Luis', 'Nguyễn', "O'Neil", 'Anne-Marie', 'J.']) expect(nameError(n)).toBeUndefined();
    for (const n of ['', 'R2D2', 'http://x.io', 'Jo--hn', '<b>', 'x'.repeat(61)]) expect(nameError(n)).toBeDefined();
  });

  it('age: at least 16 today, leap-day birthdays, not in the future', () => {
    expect(ageOn(new Date('2004-02-29T00:00:00Z'), new Date('2021-02-28T00:00:00Z'))).toBe(16);
    expect(birthError('2010-11-30', TODAY)).toBeUndefined();                 // 16 today
    expect(birthError('2010-12-01', TODAY)).toMatch(/at least 16/);
    expect(birthError('2027-01-01', TODAY)).toMatch(/future/);
    expect(birthError('1900-01-01', TODAY)).toMatch(/year/);
    expect(latestBirthDate(TODAY)).toBe('2010-11-30');
  });

  it("'other' needs words; everything else is optional", () => {
    expect(validateProfile(ok, TODAY)).toEqual({});
    expect(validateProfile({ ...ok, occupation: 'other' }, TODAY)).toEqual({ occupation_other: 'Tell us your occupation' });
    expect(Object.keys(validateProfile(emptyDraft(), TODAY)).sort()).toEqual(['date_of_birth', 'first_name', 'last_name', 'occupation']);
  });

  it('what is sent: trimmed, empty optionals as null, stale "other" text dropped', () => {
    const body = toProfileFields({ ...ok, first_name: '  Jacer ', occupation_other: 'Pilot', organization: ' ', use_cases: ['ev', 'ev'] });
    expect(body).toMatchObject({ first_name: 'Jacer', occupation_other: null, organization: null, country: null, use_cases: ['ev'], referral: null });
  });
});

describe('server errors → fields', () => {
  it('puts each validation error on its field, model-level ones on the field they name', () => {
    const err = new ApiError(422, 'VALIDATION_ERROR', 'x', null, { errors: [
      { loc: ['body', 'profile', 'first_name'], msg: 'Value error, use letters only' },
      { loc: ['body', 'profile'], msg: 'Value error, occupation_other: tell us your occupation' },
      { loc: ['body', 'email'], msg: 'value is not a valid email address: An email address must have an @-sign.' },
    ] });
    expect(fieldErrors(err)).toEqual({
      first_name: 'Use letters only', occupation_other: 'Tell us your occupation', email: 'An email address must have an @-sign.',
    });
    expect(fieldErrors(new Error('x'))).toEqual({});
  });
});

describe('small helpers', () => {
  it('greets by first name', () => {
    expect(greetingFor('Jacer', new Date(2026, 10, 30, 20))).toBe('Good evening, Jacer');
    expect(greetingFor(null, new Date(2026, 10, 30, 9))).toBe('Good morning');
    expect(greetingFor(undefined, new Date(2026, 10, 30, 3))).toBe('Up late?');
  });
  it('guesses the country from the browser languages', () => {
    expect(guessCountry(['fr-FR', 'en'])).toBe('FR');
    expect(guessCountry(['en'])).toBe('');
  });
  it('rates passwords', () => {
    expect(passwordStrength('')).toBe(0);
    expect(passwordStrength('short')).toBe(1);
    expect(passwordStrength('abcdefghij')).toBe(1 + 0);  // long enough, one kind of character
    expect(passwordStrength('Correct-Horse-Battery-9')).toBe(4);
  });
});
