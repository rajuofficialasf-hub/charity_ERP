import { describe, expect, it } from 'vitest';
import { hasComponent } from './components-on';

describe('hasComponent', () => {
  it('reads the components switched on, and finds none where the read names none', () => {
    const project = { components: ['application_form', 'donors_animals'] };
    expect(hasComponent(project, 'donors_animals')).toBe(true);
    expect(hasComponent(project, 'distribution')).toBe(false);
    expect(hasComponent({}, 'donors_animals')).toBe(false);
  });
});
