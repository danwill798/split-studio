import React from 'react';
import { UploadCloud } from 'lucide-react';

export interface DropHighlightProps {
  visible: boolean;
  text: string;
  subtext?: string;
  background?: string;
  borderColor?: string;
  boxShadow?: string;
  iconSize?: number;
  fontSize?: number;
  gap?: number;
}

export const DropHighlight: React.FC<DropHighlightProps> = ({
  visible,
  text,
  subtext,
  background = 'rgba(56, 189, 248, 0.7)',
  borderColor = '#38bdf8',
  boxShadow,
  iconSize = 20,
  fontSize = 11,
  gap = 4,
}) => {
  if (!visible) return null;

  return (
    <div
      style={{
        position: 'absolute',
        inset: 0,
        background,
        border: `2px dashed ${borderColor}`,
        boxShadow,
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        color: '#fff',
        fontWeight: 700,
        fontSize,
        zIndex: 60,
        gap,
        pointerEvents: 'none',
        textAlign: 'center',
        padding: 4,
      }}
    >
      <UploadCloud size={iconSize} color="#fff" />
      <span>{text}</span>
      {subtext && <span style={{ fontSize: 10, opacity: 0.85 }}>{subtext}</span>}
    </div>
  );
};
