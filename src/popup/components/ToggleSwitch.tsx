import React from 'react';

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
  // No custom onKeyDown: a native <button> already activates on Enter and Space.
  // A manual handler caused a double toggle on Space in Firefox, which fires
  // `click` on keyup even when keydown was prevented.
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      aria-describedby={describedBy}
      className="toggle-switch"
      onClick={onChange}
      disabled={disabled}
      style={disabled ? { opacity: 0.5, cursor: 'not-allowed' } : undefined}
    >
      <span className={`toggle-track${checked ? ' toggle-track--on' : ''}`} aria-hidden="true" />
      <span className={`toggle-knob${checked ? ' toggle-knob--on' : ''}`} aria-hidden="true" />
    </button>
  );
};
