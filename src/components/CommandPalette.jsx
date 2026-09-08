import React, { useState, useEffect, useRef } from 'react';
import * as storage from "../lib/storage.js";
import { scanAndCaptureActiveSession } from "../lib/sessionScanner.js";
import * as sfClient from "../lib/sfClient.js";

export function CommandPalette({ onClose, navigate, navItems = [], handleLockNow, orgs = {}, activeOrgId, loadAppData, addToast }) {
  const [search, setSearch] = useState("");
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [globalSObjects, setGlobalSObjects] = useState([]);
  const inputRef = useRef(null);
  const listRef = useRef(null);

  useEffect(() => {
    setSelectedIndex(0);
  }, [search]);

  useEffect(() => {
    const fetchGlobal = async () => {
      if (!activeOrgId) return;
      const org = orgs[activeOrgId];
      if (!org) return;

      try {
        const cache = await storage.getMetadataCache(activeOrgId);
        if (cache?.global?.data?.sobjects) {
          setGlobalSObjects(cache.global.data.sobjects);
          return;
        }

        const desc = await sfClient.describeGlobal(org);
        if (desc && desc.sobjects) {
          setGlobalSObjects(desc.sobjects);
          await storage.setGlobalDescribeCache(activeOrgId, desc);
        }
      } catch (err) {
        console.warn("Failed to fetch global describe for command palette:", err);
      }
    };
    fetchGlobal();
  }, [activeOrgId, orgs]);

  const orgCommands = Object.values(orgs).map(org => ({
    label: `Switch Org: ${org.label} (${org.username || org.env})`,
    category: "Orgs",
    action: async () => {
      await storage.setActiveOrgId(org.id);
      if (loadAppData) await loadAppData();
      if (addToast) addToast(`Switched to ${org.label}`, "success");
    }
  }));

  const metaCommands = globalSObjects.map(obj => ({
    label: `Explore Object: ${obj.name}`,
    category: "Metadata",
    action: () => navigate("metadata", obj.name)
  }));

  const commands = [
    ...orgCommands,
    ...navItems.map(nav => ({ label: `Go to ${nav.label}`, category: "Navigation", action: () => navigate(nav.id) })),
    {
      label: "Capture Active Browser Session",
      category: "Orgs",
      action: async () => {
        const newOrgId = await scanAndCaptureActiveSession(false, addToast);
        if (newOrgId && loadAppData) await loadAppData();
      }
    },
    { label: "Lock Vault", category: "Security", action: handleLockNow || (() => {}) },
    {
      label: "Clear Metadata Cache",
      category: "System",
      action: async () => {
        await storage.clearAllMetadataCache();
        onClose();
        window.location.reload();
      }
    },
    ...metaCommands
  ];

  const filtered = commands.filter(c => c.label.toLowerCase().includes(search.toLowerCase()));

  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        onClose();
        return;
      }
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setSelectedIndex(prev => (prev < filtered.length - 1 ? prev + 1 : prev));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setSelectedIndex(prev => (prev > 0 ? prev - 1 : prev));
      } else if (e.key === 'Enter') {
        e.preventDefault();
        if (filtered[selectedIndex]) {
          filtered[selectedIndex].action();
          onClose();
        }
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    setTimeout(() => inputRef.current?.focus(), 10);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [onClose, filtered, selectedIndex]);

  useEffect(() => {
    if (listRef.current) {
      const selectedEl = listRef.current.children[selectedIndex];
      if (selectedEl && selectedEl.scrollIntoView) {
        selectedEl.scrollIntoView({ block: 'nearest' });
      }
    }
  }, [selectedIndex]);

  return (
    <div className="modal-backdrop command-palette-backdrop" onClick={(e) => { if (e.target.className.includes('modal-backdrop')) onClose(); }}>
      <div className="modal-card command-palette-modal">
        <input
          ref={inputRef}
          type="text"
          placeholder="Search commands, objects, or connected orgs... (Esc to close)"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="command-palette-input"
        />
        <div className="command-palette-list" ref={listRef}>
          {filtered.length === 0 && <div className="command-palette-empty">No commands found.</div>}
          {filtered.map((cmd, i) => (
            <button
              key={i}
              className={`command-palette-item ${i === selectedIndex ? 'selected' : ''}`}
              onMouseEnter={() => setSelectedIndex(i)}
              onClick={() => { cmd.action(); onClose(); }}
            >
              <span>{cmd.label}</span>
              {cmd.category && <span className="pill" style={{ fontSize: '10px', opacity: 0.7 }}>{cmd.category}</span>}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
