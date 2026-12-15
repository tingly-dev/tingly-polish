import * as React from 'react';
import { describe, it, expect } from 'vitest';
import { render, screen, act } from '@testing-library/react';
import { SettingsProvider, useSettingsContext } from '../../../src/settings/contexts/SettingsContext';

let renderCount = 0;

// Mimics the real sections: re-registers on every render with a fresh saver object
function FakeSection({ pending }: { pending: boolean }) {
  const { registerSection, unregisterSection } = useSettingsContext();
  renderCount++;
  const saver = { hasPendingChanges: pending, save: async () => {} };
  React.useEffect(() => {
    registerSection('api', saver);
    return () => unregisterSection('api');
  });
  return null;
}

function Indicator() {
  const { isSectionPending } = useSettingsContext();
  return <span data-testid="dot">{isSectionPending('api') ? 'pending' : 'clean'}</span>;
}

function Harness({ pending, mounted = true }: { pending: boolean; mounted?: boolean }) {
  return (
    <SettingsProvider>
      {mounted && <FakeSection pending={pending} />}
      <Indicator />
    </SettingsProvider>
  );
}

describe('SettingsContext', () => {
  it('reflects pending changes reactively without a render loop', () => {
    renderCount = 0;
    const { rerender } = render(<Harness pending={false} />);
    expect(screen.getByTestId('dot').textContent).toBe('clean');

    act(() => rerender(<Harness pending={true} />));
    expect(screen.getByTestId('dot').textContent).toBe('pending');
    expect(renderCount).toBeLessThan(10);
  });

  it('clears the indicator once the section unmounts', async () => {
    const { rerender } = render(<Harness pending={true} />);
    expect(screen.getByTestId('dot').textContent).toBe('pending');

    await act(async () => rerender(<Harness pending={false} mounted={false} />));
    expect(screen.getByTestId('dot').textContent).toBe('clean');
  });
});
