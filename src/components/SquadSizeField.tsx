// Shows the optional squad size limit and its input when enabled.

import { AccessibleSwitch } from '@/components/AccessibleSwitch';
import { TextField } from '@/components/TextField';

type Props = {
  value: string | null;
  onChange: (value: string | null) => void;
  disabledReason?: string | null;
};

export function SquadSizeField({ value, onChange, disabledReason }: Props) {
  return (
    <>
      <AccessibleSwitch
        label="Limit squad size"
        value={value !== null}
        disabledReason={disabledReason}
        onValueChange={(enabled) => onChange(enabled ? '' : null)}
      />
      {value !== null ? (
        <TextField
          label="Max squad size"
          placeholder="e.g. 5 members"
          keyboardType="number-pad"
          value={value}
          disabledReason={disabledReason}
          onChangeText={onChange}
        />
      ) : null}
    </>
  );
}
