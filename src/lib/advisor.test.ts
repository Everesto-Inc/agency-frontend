import { co2Text, complete, entityName, factRows, preferenceText, shownAnswers, tripText, valueLabel, type Preference, type Step } from './advisor';

describe('advisor helpers', () => {
  it('shows only known facts, in plain words', () => {
    expect(factRows({ price_fr: 35990, range_km: 560, dc_kw: 175.0, body_type: 'suv', factory_country: 'KR', seats: null, year: 2025 }))
      .toEqual([['Price (FR)', 'from €35,990'], ['Range', 'up to 560 km'], ['Fast charging', 'up to 175 kW'],
                ['Body', 'SUV'], ['Made in', 'South Korea'], ['Latest model year', '2025']]);
    expect(factRows({ price_fr: null, body_type: null })).toEqual([]);
  });

  it('names cars and values in plain words', () => {
    expect(entityName('kia|ev3')).toBe('Kia EV3');
    expect(entityName('renault|5 e-tech')).toBe('Renault 5 E-Tech');
    expect(entityName('volkswagen|id.3')).toBe('Volkswagen ID.3');
    expect(valueLabel('factory_country', 'KR')).toBe('South Korea');
    expect(valueLabel('body_type', 'suv')).toBe('SUV');
    expect(valueLabel('price_fr', 27990)).toBe('€27,990');
    expect(valueLabel('seats', 5)).toBe('5');
  });

  it('knows when every question has an answer', () => {
    const step = { form: { questions: [{ key: 'budget' }, { key: 'km_per_year' }] } } as unknown as Step;
    expect(complete(step, { budget: 'b20_30' })).toBe(false);
    expect(complete(step, { budget: 'b20_30', km_per_year: 'unknown' })).toBe(true);
  });

  it('shows a question that depends on another answer only when that answer fits', () => {
    const step = { form: { questions: [
      { key: 'payment' }, { key: 'budget', when: { payment: ['cash', 'loan'] } }, { key: 'budget_month', when: { payment: ['lease'] } },
    ] } } as unknown as Step;
    expect(complete(step, { payment: 'lease' })).toBe(false);                       // monthly budget still missing
    expect(complete(step, { payment: 'lease', budget_month: 'm250_400' })).toBe(true); // the total budget isn't asked
    expect(shownAnswers(step, { payment: 'lease', budget: 'b20_30', budget_month: 'm250_400' }))
      .toEqual({ payment: 'lease', budget_month: 'm250_400' });                     // answered, then hidden: not sent
  });

  it('says trips and CO2 in plain words', () => {
    expect(tripText({ km: 800, stops: 3, minutes_per_stop: 50 })).toBe('800 km with 3 charging stops of about 50 min');
    expect(tripText({ km: 250, stops: 0 })).toBe('250 km without stopping to charge');
    expect(co2Text(3573)).toBe('3.6 t');
    expect(co2Text(640)).toBe('640 kg');
  });

  it('reads saved answers back as text', () => {
    const p = (value: unknown) => ({ domain: 'ev', key: 'k', value, source: 'form', updated_at: '' }) as Preference;
    expect(preferenceText(p({ option: 'b20_30', value: { min: 20000, max: 30000 } }))).toBe('20,000–30,000');
    expect(preferenceText(p({ option: 'lt20', value: { max: 20000 } }))).toBe('up to 20,000');
    expect(preferenceText(p({ option: 'suv', value: 'suv' }))).toBe('SUV');
    expect(preferenceText(p({ option: 'unknown', value: 13000, default: true }))).toBe('not known (an average is used)');
    expect(preferenceText(p('FR'))).toBe('FR');
    expect(preferenceText(p({ option: 'diesel', value: { fuel: 'diesel', l_100km: 5.8 } }))).toBe('Diesel');
    expect(preferenceText(p({ option: 'none', value: {} }))).toBe('No car yet');
    expect(preferenceText(p({ option: 'lease', value: 'lease' }))).toBe('Leasing');
  });
});
