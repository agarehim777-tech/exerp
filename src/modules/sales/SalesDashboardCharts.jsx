// recharts is the largest part of the Satış paneli bundle (~400 KB) and is used only here, so the charts
// load on their own after the figures and rankings are already on screen.
import {
  CartesianGrid, Cell, Line, LineChart, Pie, PieChart,
  ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts';
import { formatAmount, formatNumber } from "../../services/format.js";

const money = (value) => formatAmount(value);

export function DailySalesChart({ daily }) {
  return (
    <ResponsiveContainer width="100%" height="100%">
      <LineChart data={daily} margin={{ top: 10, right: 12, left: -10, bottom: 0 }}>
        <CartesianGrid strokeDasharray="3 3" stroke="#e7ece9" vertical={false} />
        <XAxis dataKey="day" axisLine={false} tickLine={false} tick={{ fontSize: 11, fill: '#70827b' }} tickFormatter={(day) => day?.slice(5)} />
        <YAxis axisLine={false} tickLine={false} tick={{ fontSize: 11, fill: '#70827b' }} width={58} tickFormatter={(value) => formatNumber(Number(value))} />
        <Tooltip formatter={(value) => [money(value), 'Satış']} labelFormatter={(label) => `Tarix: ${label}`} contentStyle={{ borderRadius: 10, borderColor: '#dbe4df' }} />
        <Line type="monotone" dataKey="amount" stroke="#0f9f75" strokeWidth={3} dot={{ r: 3, fill: '#fff', strokeWidth: 2 }} activeDot={{ r: 5 }} />
      </LineChart>
    </ResponsiveContainer>
  );
}

export function StatusDonutChart({ statusData }) {
  return (
    <ResponsiveContainer width="100%" height="100%">
      <PieChart>
        <Pie data={statusData} dataKey="value" nameKey="name" outerRadius="88%" innerRadius="62%" paddingAngle={2} stroke="none">
          {statusData.map((status) => <Cell key={status.name} fill={status.color} />)}
        </Pie>
        <Tooltip formatter={(value, name) => [value, name]} contentStyle={{ borderRadius: 10, borderColor: '#dbe4df' }} />
      </PieChart>
    </ResponsiveContainer>
  );
}
