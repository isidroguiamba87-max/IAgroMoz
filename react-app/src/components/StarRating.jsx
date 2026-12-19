import { useState } from 'react'

function StarRating({ rating = 0, onRate = null, readonly = false, size = 'md' }) {
  const [hover, setHover] = useState(0)
  
  const sizes = {
    sm: 'text-sm',
    md: 'text-xl',
    lg: 'text-3xl'
  }
  
  const sizeClass = sizes[size] || sizes.md

  return (
    <div className="flex items-center gap-1">
      {[1, 2, 3, 4, 5].map((star) => {
        // Só leitura: <span>, não é botão. Para votar: alvo de 40x40 no dedo.
        const Tag = readonly ? 'span' : 'button'
        return (
        <Tag
          key={star}
          {...(readonly ? {} : {
            type: 'button',
            'aria-label': `${star} estrela${star > 1 ? 's' : ''}`,
            onClick: () => onRate && onRate(star),
            onMouseEnter: () => setHover(star),
            onMouseLeave: () => setHover(0),
          })}
          className={`${sizeClass} transition-all ${
            readonly ? 'cursor-default' : 'min-w-10 min-h-10 inline-flex items-center justify-center cursor-pointer hover:scale-110'
          }`}
        >
          <span
            className={
              star <= (hover || rating)
                ? 'text-yellow-400'
                : 'text-gray-300'
            }
          >
            ★
          </span>
        </Tag>
        )
      })}
      {rating > 0 && (
        <span className="ml-2 text-sm text-gray-600 font-medium">
          {rating.toFixed(1)}
        </span>
      )}
    </div>
  )
}

export default StarRating
