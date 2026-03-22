"use client";

import { useState, useEffect, useRef } from "react";
import { useTxFeed, type TxEntry } from "@/hooks/useTxFeed";

export function TxThroughput({ ping }: { ping: number | null }) {
  const entries = useTxFeed();

  return (
    <div className="absolute top-4 left-4 z-40 pointer-events-none select-none">
      <div
        className="bg-black/70 backdrop-blur-sm rounded-lg border border-gray-700/50 px-3 py-2"
        style={{ minWidth: 280, maxWidth: 340 }}
      >
        {/* Header */}
        <div className="flex items-center justify-between mb-1.5">
          <span className="text-[10px] font-bold uppercase tracking-widest text-gray-400">
            Ephemeral Rollup Throughput
          </span>
          {ping !== null && (
            <span
              className="text-[10px] font-mono font-bold px-1.5 py-0.5 rounded"
              style={{
                color: ping < 200 ? "#14F195" : ping < 500 ? "#FF9900" : "#FF2D78",
                backgroundColor: ping < 200 ? "#14F19520" : ping < 500 ? "#FF990020" : "#FF2D7820",
              }}
            >
              {ping}ms
            </span>
          )}
        </div>

        {/* Tx list */}
        <div className="space-y-0.5">
          {entries.length === 0 && (
            <div className="text-[10px] text-gray-600 font-mono py-1">
              Waiting for transactions...
            </div>
          )}
          {entries.map((entry) => (
            <TxRow key={entry.id} entry={entry} />
          ))}
        </div>
      </div>
    </div>
  );
}

function TxRow({ entry }: { entry: TxEntry }) {
  const sigShort = entry.sig.slice(0, 8) + "..." + entry.sig.slice(-4);
  const age = Math.floor((Date.now() - entry.timestamp) / 1000);
  const ageStr = age < 1 ? "now" : `${age}s`;

  return (
    <div className="flex items-center gap-1.5 text-[10px] font-mono leading-tight">
      {/* Player color dot */}
      <div
        className="w-2 h-2 rounded-full flex-shrink-0"
        style={{ backgroundColor: entry.playerColor }}
      />
      {/* Name */}
      <span className="text-gray-400 w-10 truncate flex-shrink-0">
        {entry.playerName}
      </span>
      {/* Arrow */}
      <span className={entry.type === "out" ? "text-[#00D4FF]" : "text-[#14F195]"}>
        {entry.type === "out" ? "↑" : "↓"}
      </span>
      {/* Signature */}
      <span className="text-gray-300 flex-1 truncate">{sigShort}</span>
      {/* Ping */}
      {entry.pingMs !== undefined && (
        <span
          className="flex-shrink-0"
          style={{
            color: entry.pingMs < 200 ? "#14F195" : entry.pingMs < 500 ? "#FF9900" : "#FF2D78",
          }}
        >
          {entry.pingMs}ms
        </span>
      )}
      {/* Age */}
      <span className="text-gray-600 w-6 text-right flex-shrink-0">{ageStr}</span>
    </div>
  );
}
