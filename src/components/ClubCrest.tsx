import React from 'react';
import { SpecialAbilityId } from '../types/game';

interface ClubCrestProps {
  shortName: string;
  primaryColor: string;
  accentColor?: string;
  size?: number;
}

export const ClubCrest: React.FC<ClubCrestProps> = ({
  shortName,
  primaryColor,
  accentColor = '#FFFFFF',
  size = 36,
}) => {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 40 44"
      fill="none"
      aria-hidden="true"
      className="shrink-0"
    >
      <path
        d="M20 2L36 7.5V21.5C36 31.8 29.1 38.7 20 42C10.9 38.7 4 31.8 4 21.5V7.5L20 2Z"
        fill="#0F1815"
        stroke={primaryColor}
        strokeWidth="2.4"
      />
      <path
        d="M20 5.5L32.5 9.8V21.2C32.5 29.4 27 35 20 38C13 35 7.5 29.4 7.5 21.2V9.8L20 5.5Z"
        fill={primaryColor}
        fillOpacity="0.18"
      />
      <path d="M20 5.5V38" stroke={accentColor} strokeOpacity="0.22" strokeWidth="1" />
      <text
        x="20"
        y="25"
        textAnchor="middle"
        fill="#EDF3EF"
        fontSize="11.5"
        fontWeight="700"
        fontFamily="Barlow Condensed, sans-serif"
        letterSpacing="0.04em"
      >
        {shortName.slice(0, 3)}
      </text>
    </svg>
  );
};

interface AbilityIconProps {
  ability: SpecialAbilityId;
  size?: number;
}

export const AbilityIcon: React.FC<AbilityIconProps> = ({ ability, size = 16 }) => {
  if (ability === 'INFILTRACAO') {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true" className="shrink-0">
        <path d="M5 19L19 5M19 5H10M19 5V14" stroke="#F59E0B" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
        <circle cx="6" cy="18" r="2.2" fill="#F59E0B" />
      </svg>
    );
  }
  if (ability === 'CORREDOR_LIVRE') {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true" className="shrink-0">
        <path d="M4 12H20M20 12L14 6M20 12L14 18" stroke="#F59E0B" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M4 6H9M4 18H9" stroke="#F59E0B" strokeWidth="1.6" strokeLinecap="round" strokeOpacity="0.6" />
      </svg>
    );
  }
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true" className="shrink-0">
      <path d="M12 3L19 7V13C19 17.2 15.9 20.1 12 21.5C8.1 20.1 5 17.2 5 13V7L12 3Z" stroke="#F59E0B" strokeWidth="2" />
      <circle cx="12" cy="12" r="2.6" fill="#F59E0B" />
    </svg>
  );
};

export const TitleEmblem: React.FC = () => (
  <svg width="350" height="72" viewBox="0 0 350 72" fill="none" aria-label="Prancheta 12" className="max-w-full h-auto">
    {/* Tactical pitch crest mark */}
    <rect x="2" y="8" width="56" height="56" rx="10" fill="#112A1E" stroke="#10B981" strokeWidth="2" />
    <line x1="21" y1="8" x2="21" y2="64" stroke="#10B981" strokeOpacity="0.35" strokeWidth="1.2" />
    <line x1="39" y1="8" x2="39" y2="64" stroke="#10B981" strokeOpacity="0.35" strokeWidth="1.2" />
    <line x1="2" y1="27" x2="58" y2="27" stroke="#10B981" strokeOpacity="0.35" strokeWidth="1.2" />
    <line x1="2" y1="45" x2="58" y2="45" stroke="#10B981" strokeOpacity="0.35" strokeWidth="1.2" />
    <circle cx="16" cy="48" r="4" fill="#EDF3EF" />
    <circle cx="30" cy="36" r="4" fill="#10B981" />
    <path d="M33 33L46 20" stroke="#F59E0B" strokeWidth="2.2" strokeLinecap="round" strokeDasharray="3 3" />
    <circle cx="48" cy="18" r="4.5" fill="#F59E0B" />
    {/* Wordmark */}
    <text
      x="72"
      y="43"
      fill="#EDF3EF"
      fontSize="38"
      fontWeight="800"
      fontFamily="Barlow Condensed, sans-serif"
      letterSpacing="0.03em"
    >
      PRANCHETA 12
    </text>
    <text
      x="73"
      y="61"
      fill="#9EB3A7"
      fontSize="12"
      fontWeight="600"
      fontFamily="Plus Jakarta Sans, sans-serif"
      letterSpacing="0.07em"
    >
      MANAGER TERRITORIAL &amp; LEILÃO
    </text>
  </svg>
);
