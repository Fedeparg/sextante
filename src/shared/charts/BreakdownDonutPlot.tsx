"use client";

import { Cell, Pie, PieChart, ResponsiveContainer } from "recharts";
import type { DonutSlice } from "./BreakdownDonut";

/**
 * The Recharts part of `BreakdownDonut`, split out so `next/dynamic` loads Recharts after
 * hydration (see `TimeSeriesPlot` for why that changes nothing visible).
 */
export default function BreakdownDonutPlot({ data }: { data: readonly DonutSlice[] }) {
  return (
    <ResponsiveContainer>
      <PieChart>
        <Pie
          data={data.map((d) => ({ ...d, value: Math.max(0, d.value) }))}
          dataKey="value"
          nameKey="name"
          innerRadius={62}
          outerRadius={92}
          paddingAngle={2}
          stroke="none"
          isAnimationActive={false}
        >
          {data.map((d) => (
            <Cell key={d.name} fill={d.color} />
          ))}
        </Pie>
      </PieChart>
    </ResponsiveContainer>
  );
}
