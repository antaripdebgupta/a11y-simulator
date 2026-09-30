import React from 'react';
import '@testing-library/jest-dom';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { RecoveryBoundary } from '../../src/shared/RecoveryBoundary';

const ProblemChild: React.FC<{ shouldCrash?: boolean }> = ({ shouldCrash }) => {
  if (shouldCrash) {
    throw new Error('Test crash error');
  }
  return <div>Normal Content</div>;
};

describe('RecoveryBoundary', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // Suppress console.error during expected React error boundary catches
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  it('renders children when no error occurs', () => {
    render(
      <RecoveryBoundary fallbackLabel="Test Surface">
        <ProblemChild />
      </RecoveryBoundary>
    );

    expect(screen.getByText('Normal Content')).toBeInTheDocument();
  });

  it('renders card recovery UI when child crashes and compact is false', () => {
    render(
      <RecoveryBoundary fallbackLabel="Contrast Checker">
        <ProblemChild shouldCrash />
      </RecoveryBoundary>
    );

    expect(screen.getByRole('alert')).toBeInTheDocument();
    expect(screen.getByText(/Contrast Checker crashed/)).toBeInTheDocument();
    expect(screen.getByText('Retry')).toBeInTheDocument();
    expect(screen.getByText('Copy error')).toBeInTheDocument();
  });

  it('renders compact recovery UI when compact is true', () => {
    render(
      <RecoveryBoundary fallbackLabel="Tab Order" compact>
        <ProblemChild shouldCrash />
      </RecoveryBoundary>
    );

    expect(screen.getByRole('alert')).toBeInTheDocument();
    expect(screen.getByText(/Tab Order crashed/)).toBeInTheDocument();
    expect(screen.getByText('Retry')).toBeInTheDocument();
    expect(screen.queryByText('Copy error')).not.toBeInTheDocument();
  });

  it('calls onReset when Retry button is clicked', () => {
    const onReset = vi.fn();
    render(
      <RecoveryBoundary fallbackLabel="Test Section" onReset={onReset}>
        <ProblemChild shouldCrash />
      </RecoveryBoundary>
    );

    expect(screen.getByText(/Test Section crashed/)).toBeInTheDocument();

    const retryBtn = screen.getByText('Retry');
    fireEvent.click(retryBtn);

    expect(onReset).toHaveBeenCalledTimes(1);
  });

  it('resets error state when fallbackLabel prop changes', () => {
    const { rerender } = render(
      <RecoveryBoundary fallbackLabel="Initial Section">
        <ProblemChild shouldCrash />
      </RecoveryBoundary>
    );

    expect(screen.getByText(/Initial Section crashed/)).toBeInTheDocument();

    rerender(
      <RecoveryBoundary fallbackLabel="New Section">
        <ProblemChild shouldCrash={false} />
      </RecoveryBoundary>
    );

    expect(screen.getByText('Normal Content')).toBeInTheDocument();
  });
});
