# Architecture rules

- Ledger operations must receive both selected account and receiving-address indices and verify the device address against the selected address before signing; this prevents displayed and signing accounts from diverging.