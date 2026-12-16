import React from 'react';

function hashHue(str = '') {
  let h = 0;
  for (let i = 0; i < str.length; i++) h = (h * 31 + str.charCodeAt(i)) % 360;
  return h;
}

export default function Avatar({ name = '?', size = 36 }) {
  const initials = (name || '?').trim().split(/\s+/).slice(0, 2).map(s => s[0]?.toUpperCase() || '').join('') || '?';
  const hue = hashHue(name);
  const style = {
    width: size, height: size, borderRadius: '50%',
    background: `hsl(${hue} 32% 42%)`,
    color: '#fff', display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
    fontWeight: 600, fontSize: size * 0.4, letterSpacing: 0, flex: '0 0 auto',
  };
  return <span style={style} aria-hidden>{initials}</span>;
}
