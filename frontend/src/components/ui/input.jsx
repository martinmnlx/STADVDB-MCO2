import { clsx } from 'clsx'
import { twMerge } from 'tailwind-merge'

export function Input({ className, type, ...props }) {
  return (
    <input
      type={type}
      data-slot="input"
      className={twMerge(clsx(
        'h-10 min-w-0 rounded-md border border-slate-300 bg-white px-3 text-sm text-slate-900 placeholder:text-slate-500 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 disabled:opacity-50 aria-invalid:border-red-700 file:mr-3 file:h-full file:border-0 file:bg-transparent file:text-sm file:font-medium',
        className,
      ))}
      {...props}
    />
  )
}
