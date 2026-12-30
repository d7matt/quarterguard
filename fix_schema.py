import json
with open('src/storage/testing/dbSchema.json.bak', 'r') as f:
    data = json.load(f)

# Add the new tables
data['device_push_tokens']['write'].append('GUARD')
data['patrol_events'] = {
  'columns': {
    'event_id': {'type': 'uuid', 'required': True},
    'company_id': {'type': 'uuid', 'required': True},
    'region_id': {'type': 'uuid', 'required': False},
    'zone_id': {'type': 'uuid', 'required': False},
    'client_id': {'type': 'uuid', 'required': False},
    'site_id': {'type': 'uuid', 'required': False},
    'device_id': {'type': 'text', 'required': True},
    'sequence_number': {'type': 'integer', 'required': True},
    'prev_event_hash': {'type': 'text', 'required': True},
    'event_hash': {'type': 'text', 'required': True},
    'kind': {'type': 'text', 'required': True},
    'scanned_by_id': {'type': 'uuid', 'required': True},
    'guard_on_post_id': {'type': 'uuid', 'required': False},
    'device_timestamp_utc': {'type': 'timestamp with time zone', 'required': True},
    'device_upload_utc': {'type': 'timestamp with time zone', 'required': True},
    'lat': {'type': 'double precision', 'required': False},
    'lng': {'type': 'double precision', 'required': False},
    'accuracy_meters': {'type': 'double precision', 'required': False},
    'distance_from_site_meters': {'type': 'double precision', 'required': False},
    'verification_status': {'type': 'text', 'required': True},
    'fraud_flags': {'type': 'jsonb', 'required': False},
    'status': {'type': 'text', 'required': True},
    'inspection': {'type': 'jsonb', 'required': False},
    'notes': {'type': 'text', 'required': False},
    'source': {'type': 'text', 'required': False},
    'client_safe_summary': {'type': 'text', 'required': False}
  },
  'checks': {},
  'unique': [['event_id']],
  'refs': {
    'scanned_by_id': 'guards',
    'site_id': 'sites'
  },
  'write': ['DIRECTOR', 'REGIONAL_MANAGER', 'MANAGER', 'SUPERVISOR', 'DUTY_OFFICER', 'GUARD']
}
data['roster_assignments'] = {
  'columns': {
    'id': {'type': 'uuid', 'required': True},
    'company_id': {'type': 'uuid', 'required': True},
    'site_id': {'type': 'uuid', 'required': True},
    'guard_id': {'type': 'uuid', 'required': True},
    'shift_date': {'type': 'date', 'required': True},
    'shift_type': {'type': 'text', 'required': True},
    'status': {'type': 'text', 'required': True},
    'updated_at': {'type': 'timestamp with time zone', 'required': True}
  },
  'checks': {},
  'unique': [['id']],
  'refs': {
    'guard_id': 'guards',
    'site_id': 'sites'
  },
  'write': ['DIRECTOR', 'REGIONAL_MANAGER', 'MANAGER', 'SUPERVISOR', 'DUTY_OFFICER']
}
data['pay_statements'] = {
  'columns': {
    'id': {'type': 'uuid', 'required': True},
    'company_id': {'type': 'uuid', 'required': True},
    'guard_id': {'type': 'uuid', 'required': True},
    'month_label': {'type': 'text', 'required': True},
    'base_pay_ugx': {'type': 'bigint', 'required': True},
    'overtime_ugx': {'type': 'bigint', 'required': True},
    'allowances_ugx': {'type': 'bigint', 'required': True},
    'nssf_employee_ugx': {'type': 'bigint', 'required': True},
    'paye_tax_ugx': {'type': 'bigint', 'required': True},
    'advances_ugx': {'type': 'bigint', 'required': True},
    'kit_deductions_ugx': {'type': 'bigint', 'required': True},
    'net_pay_ugx': {'type': 'bigint', 'required': True},
    'notes': {'type': 'text', 'required': False},
    'acknowledged_at_utc': {'type': 'timestamp with time zone', 'required': False},
    'updated_at': {'type': 'timestamp with time zone', 'required': False}
  },
  'checks': {},
  'unique': [['id']],
  'refs': {
    'guard_id': 'guards'
  },
  'write': ['DIRECTOR', 'REGIONAL_MANAGER', 'MANAGER', 'SUPERVISOR']
}

with open('src/storage/testing/dbSchema.json', 'w') as f:
    json.dump(data, f, indent=2)
    f.write('\n')

print('Done!')