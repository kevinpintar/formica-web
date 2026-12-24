interface StarsProps {
  rating: number | null
  onChange: (rating: number | null) => void
}

export function Stars({ rating, onChange }: StarsProps) {
  return (
    <div className="stars" aria-label="Personal rating">
      {[1, 2, 3, 4, 5].map((value) => (
        <button
          key={value}
          type="button"
          className={rating !== null && rating >= value ? 'on' : ''}
          onClick={() => onChange(rating === value ? null : value)}
          aria-label={`${value} star${value === 1 ? '' : 's'}`}
        >
          ★
        </button>
      ))}
    </div>
  )
}
