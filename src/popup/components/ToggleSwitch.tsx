import React, { useCallback } from 'react';

interface ToggleSwitchProps {
  checked: boolean;
  onChange: () => void;
  label: string;
  describedBy?: string;
  disabled?: boolean;
}

export const ToggleSwitch: React.FC<ToggleSwitchProps> = ({
  checked,
  onChange,
  label,
  describedBy,
  disabled,
}) => {
  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLButtonElement>) => {
      // space and enter both activate a switch per ARIA authoring guide
      if (e.key === ' ' || e.key === 'Enter') {
        e.preventDefault();
        onChange();
      }
    },
    [onChange]
  );

  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      aria-describedby={describedBy}
      className="toggle-switch"
      onClick={onChange}
      onKeyDown={handleKeyDown}
      disabled={disabled}
      style={disabled ? { opacity: 0.5, cursor: 'not-allowed' } : undefined}
    >
      <span className={`toggle-track${checked ? ' toggle-track--on' : ''}`} aria-hidden="true" />
      <span className={`toggle-knob${checked ? ' toggle-knob--on' : ''}`} aria-hidden="true" />
    </button>
  );
};
