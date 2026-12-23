'use client';

import React, { useEffect, useState, useRef } from 'react';

interface StatChartProps {
  value: number;
  label: string;
  sublabel?: string;
  color?: string;
  delay?: number;
}

export function CircularProgress({ value, label, sublabel, color = '#fff', delay = 0 }: StatChartProps) {
  const [animatedValue, setAnimatedValue] = useState(0);
  const [isVisible, setIsVisible] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  
  const circumference = 2 * Math.PI * 45;
  const strokeDashoffset = circumference - (animatedValue / 100) * circumference;

  useEffect(() => {
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting && !isVisible) {
          setIsVisible(true);
          setTimeout(() => {
            const duration = 1500;
            const steps = 60;
            const increment = value / steps;
            let current = 0;
            
            const timer = setInterval(() => {
              current += increment;
              if (current >= value) {
                setAnimatedValue(value);
                clearInterval(timer);
              } else {
                setAnimatedValue(current);
              }
            }, duration / steps);
          }, delay);
        }
      },
      { threshold: 0.5 }
    );

    if (ref.current) observer.observe(ref.current);
    return () => observer.disconnect();
  }, [value, delay, isVisible]);

  return (
    <div ref={ref} className="flex flex-col items-center gap-4">
      <div className="relative w-32 h-32">
        <svg className="w-full h-full transform -rotate-90">
          {/* Background circle */}
          <circle
            cx="64"
            cy="64"
            r="45"
            fill="none"
            stroke="var(--glass-border-subtle)"
            strokeWidth="8"
          />
          {/* Progress circle */}
          <circle
            cx="64"
            cy="64"
            r="45"
            fill="none"
            stroke={color}
            strokeWidth="8"
            strokeLinecap="round"
            strokeDasharray={circumference}
            strokeDashoffset={strokeDashoffset}
            style={{
              transition: 'stroke-dashoffset 0.1s ease-out',
              filter: `drop-shadow(0 0 8px ${color}40)`,
            }}
          />
        </svg>
        {/* Center text */}
        <div className="absolute inset-0 flex flex-col items-center justify-center">
          <span className="text-3xl font-bold stat-value">{Math.round(animatedValue)}%</span>
        </div>
      </div>
      <div className="text-center">
        <p className="card-title font-semibold">{label}</p>
        {sublabel && <p className="card-subtitle text-xs mt-1">{sublabel}</p>}
      </div>
    </div>
  );
}

export function BarChart({ data }: { data: { label: string; value: number; color: string }[] }) {
  const [isVisible, setIsVisible] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) setIsVisible(true);
      },
      { threshold: 0.5 }
    );

    if (ref.current) observer.observe(ref.current);
    return () => observer.disconnect();
  }, []);

  const maxValue = Math.max(...data.map(d => d.value));

  return (
    <div ref={ref} className="flex items-end justify-center gap-6 h-40">
      {data.map((item, index) => (
        <div key={index} className="flex flex-col items-center gap-2">
          <div
            className="w-12 rounded-t-lg transition-all duration-1000 ease-out"
            style={{
              height: isVisible ? `${(item.value / maxValue) * 100}%` : '0%',
              background: `linear-gradient(to top, ${item.color}40, ${item.color})`,
              boxShadow: `0 0 20px ${item.color}40`,
              transitionDelay: `${index * 100}ms`,
            }}
          />
          <span className="text-xs chart-label">{item.label}</span>
        </div>
      ))}
    </div>
  );
}

export function SpeedComparison() {
  const [isVisible, setIsVisible] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) setIsVisible(true);
      },
      { threshold: 0.5 }
    );

    if (ref.current) observer.observe(ref.current);
    return () => observer.disconnect();
  }, []);

  return (
    <div ref={ref} className="space-y-6">
      {/* AgMail */}
      <div className="space-y-2">
        <div className="flex justify-between text-sm">
          <span className="card-title font-medium">AgMail</span>
          <span className="text-emerald-400">18s</span>
        </div>
        <div className="h-3 rounded-full overflow-hidden" style={{ background: 'var(--glass-bg-subtle)' }}>
          <div
            className="h-full rounded-full transition-all duration-1000 ease-out"
            style={{
              width: isVisible ? '30%' : '0%',
              background: 'linear-gradient(90deg, #10b981, #34d399)',
              boxShadow: '0 0 10px #10b98180',
            }}
          />
        </div>
      </div>

      {/* Traditional AI */}
      <div className="space-y-2">
        <div className="flex justify-between text-sm">
          <span className="card-subtitle">Pure AI</span>
          <span className="card-subtitle">60s</span>
        </div>
        <div className="h-3 rounded-full overflow-hidden" style={{ background: 'var(--glass-bg-subtle)' }}>
          <div
            className="h-full rounded-full transition-all duration-1500 ease-out"
            style={{
              width: isVisible ? '100%' : '0%',
              background: 'linear-gradient(90deg, #374151, #4b5563)',
              transitionDelay: '200ms',
            }}
          />
        </div>
      </div>
    </div>
  );
}

export function ProcessFlowDiagram() {
  const [isVisible, setIsVisible] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) setIsVisible(true);
      },
      { threshold: 0.3 }
    );

    if (ref.current) observer.observe(ref.current);
    return () => observer.disconnect();
  }, []);

  const steps = [
    { icon: '📧', label: 'Inbox', percent: '100%' },
    { icon: '⚡', label: 'Filter', percent: '70%' },
    { icon: '🤖', label: 'AI', percent: '30%' },
    { icon: '✓', label: 'Done', percent: '100%' },
  ];

  return (
    <div ref={ref} className="flex items-center justify-between gap-2">
      {steps.map((step, index) => (
        <React.Fragment key={index}>
          <div
            className="flex flex-col items-center gap-2 transition-all duration-500"
            style={{
              opacity: isVisible ? 1 : 0,
              transform: isVisible ? 'translateY(0)' : 'translateY(20px)',
              transitionDelay: `${index * 150}ms`,
            }}
          >
            <div className="w-14 h-14 rounded-2xl illustration-row flex items-center justify-center text-2xl">
              {step.icon}
            </div>
            <span className="text-xs chart-label">{step.label}</span>
            <span className="text-xs text-muted">{step.percent}</span>
          </div>
          {index < steps.length - 1 && (
            <div
              className="flex-1 h-px transition-all duration-500"
              style={{
                background: isVisible
                  ? 'var(--glass-border)'
                  : 'transparent',
                transitionDelay: `${index * 150 + 100}ms`,
              }}
            />
          )}
        </React.Fragment>
      ))}
    </div>
  );
}
