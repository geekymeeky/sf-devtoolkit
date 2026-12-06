// A band across the top of the window while a production org is active. Color, position
// and text together, so it reads at a glance and without color vision. Teams that find it
// noisy can turn it down to a thin stripe per org (Orgs → Edit → "Quiet production band").
import React from 'react';
import { Icon } from './icons.jsx';

export function EnvBand({ org }) {
  if (org?.env !== 'production') return null;
  if (org.quietProdBand) return <div className="env-band env-band-quiet" aria-hidden="true" />;
  return (
    <div className="env-band" role="status" aria-label={`Production org: ${org.label}`}>
      <Icon name="shield" size={12} />
      <strong>PRODUCTION</strong>
      <span className="env-band-org">{org.label}</span>
      <span className="env-band-note">Real data. Changes ask you to type the org name.</span>
    </div>
  );
}
