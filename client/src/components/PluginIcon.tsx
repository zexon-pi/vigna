import { useState } from 'react';

interface PluginIconProps {
  name: string;
  accent: string;
  iconUrl?: string;
  size?: number;
}

export function PluginIcon({ name, accent, iconUrl, size = 24 }: PluginIconProps) {
  const [failed, setFailed] = useState(false);
  const lower = name.toLowerCase();

  if (lower.includes('youtube')) {
    return (
      <span
        className="plugin-icon-fallback"
        style={{ width: size, height: size, backgroundColor: '#FF0000' }}
      >
        <svg viewBox="0 0 24 24" width={Math.round(size * 0.65)} height={Math.round(size * 0.65)} fill="#ffffff">
          <path d="M21.58 7.19a2.75 2.75 0 0 0-1.94-1.95C17.93 4.8 12 4.8 12 4.8s-5.93 0-7.64.44A2.75 2.75 0 0 0 2.42 7.2 28.6 28.6 0 0 0 2 12a28.6 28.6 0 0 0 .42 4.81 2.75 2.75 0 0 0 1.94 1.95c1.71.44 7.64.44 7.64.44s5.93 0 7.64-.44a2.75 2.75 0 0 0 1.94-1.95A28.6 28.6 0 0 0 22 12a28.6 28.6 0 0 0-.42-4.81ZM10 15.2V8.8L15.6 12 10 15.2Z" />
        </svg>
      </span>
    );
  }

  if (iconUrl && !failed) {
    return (
      <img
        src={iconUrl}
        alt={name}
        width={size}
        height={size}
        className="plugin-icon-img"
        loading="lazy"
        onError={() => setFailed(true)}
      />
    );
  }

  const initials =
    name
      .replace(/[^a-zA-Z0-9 ]/g, '')
      .split(' ')
      .filter(Boolean)
      .slice(0, 2)
      .map((w) => w[0]?.toUpperCase() ?? '')
      .join('') || 'P';

  return (
    <span
      className="plugin-icon-fallback"
      style={{
        width: size,
        height: size,
        backgroundColor: accent,
        fontSize: Math.max(9, Math.round(size * 0.42)),
      }}
    >
      {initials}
    </span>
  );
}
