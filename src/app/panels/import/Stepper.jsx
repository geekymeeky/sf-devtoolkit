// Progress indicator for the four import steps.
import React from 'react';

export function Stepper({ step }) {
  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        position: 'relative',
        maxWidth: '800px',
        margin: '0 auto 60px auto',
      }}
    >
      {/* Background connecting line */}
      <div
        style={{
          position: 'absolute',
          top: '20px',
          left: '10%',
          right: '10%',
          height: '2px',
          background: 'var(--border)',
          zIndex: 0,
          transform: 'translateY(-50%)',
        }}
      />
      {/* Active connecting line */}
      <div
        style={{
          position: 'absolute',
          top: '20px',
          left: '10%',
          width: `${((step - 1) / 3) * 80}%`,
          height: '2px',
          background: 'var(--brand)',
          zIndex: 0,
          transform: 'translateY(-50%)',
          transition: 'width 0.4s cubic-bezier(0.4, 0, 0.2, 1)',
        }}
      />

      {[
        { id: 1, label: 'Upload data' },
        { id: 2, label: 'Object' },
        { id: 3, label: 'Map fields' },
        { id: 4, label: 'Run' },
      ].map(s => {
        const isActive = step === s.id;
        const isCompleted = step > s.id;
        return (
          <div
            key={s.id}
            style={{
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              zIndex: 1,
              position: 'relative',
              width: '100px',
            }}
          >
            <div
              style={{
                width: '40px',
                height: '40px',
                borderRadius: '50%',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                background: isCompleted
                  ? 'var(--brand)'
                  : isActive
                    ? 'var(--brand)'
                    : 'var(--bg-elevated)',
                border: `2px solid ${isActive || isCompleted ? 'transparent' : 'var(--border)'}`,
                color: isActive || isCompleted ? 'white' : 'var(--text-dim)',
                boxShadow: isActive ? '0 0 0 6px rgba(56, 189, 248, 0.15)' : 'none',
                transition: 'all 0.4s cubic-bezier(0.4, 0, 0.2, 1)',
                fontSize: '16px',
                fontWeight: 'bold',
              }}
            >
              {isCompleted ? '✓' : s.id}
            </div>
            <div
              style={{
                fontSize: '13px',
                fontWeight: isActive ? '600' : '500',
                color: isActive || isCompleted ? 'var(--text)' : 'var(--text-dim)',
                position: 'absolute',
                top: '50px',
                whiteSpace: 'nowrap',
                transition: 'all 0.3s ease',
              }}
            >
              {s.label}
            </div>
          </div>
        );
      })}
    </div>
  );
}
