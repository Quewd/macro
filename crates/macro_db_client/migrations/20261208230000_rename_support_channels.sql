-- Signup support channels were named `Macro Support x <local part>`; new ones
-- are named `Quewd Support x <local part>`. Rename the existing ones so every
-- support channel carries the new name. Readers still accept the old prefix.
UPDATE comms_channels
SET name = 'Quewd Support x ' || substr(name, length('Macro Support x ') + 1)
WHERE name LIKE 'Macro Support x %';
