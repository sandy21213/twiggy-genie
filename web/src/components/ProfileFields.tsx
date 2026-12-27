import type {DeliveryProfile,Diet} from '../types'

interface ProfileFieldsProps {
  value: DeliveryProfile
  onChange: (value: DeliveryProfile) => void
}

const cities = [
  'Bengaluru',
  'Mumbai',
  'Delhi',
  'Hyderabad',
  'Pune',
  'Chennai'
]

const diets: Diet[] = [
  'veg',
  'jain',
  'eggetarian',
  'nonveg'
]

const allergens = [
  'peanut',
  'tree_nut',
  'soy',
  'gluten',
  'egg',
  'shellfish',
  'dairy'
]

const fieldClass =
  'mt-2 w-full rounded-xl border border-border bg-white px-4 py-3 outline-none focus:border-brand'

export default function ProfileFields({
  value,
  onChange
}: ProfileFieldsProps) {

  function toggleAllergen(allergen: string) {
    const selected =
      value.allergens.includes(allergen)

    const updated = selected
      ? value.allergens.filter(
        item => item !== allergen
      )
      : [...value.allergens, allergen]

    onChange({
      ...value,
      allergens: updated
    })
  }

  return (
    <div className="space-y-5">

      <label className="block text-sm font-medium">
        Delivery city

        <select
          required
          value={value.city}
          onChange={event =>
            onChange({
              ...value,
              city: event.target.value,
              lat: undefined,
              lng: undefined
            })
          }
          className={fieldClass}
        >
          {cities.map(city => (
            <option key={city} value={city}>
              {city}
            </option>
          ))}
        </select>
      </label>

      <label className="block text-sm font-medium">
        Delivery address

        <input
          required
          maxLength={300}
          value={value.address}
          placeholder="House number, street and locality"
          onChange={event =>
            onChange({
              ...value,
              address: event.target.value,
              lat: undefined,
              lng: undefined
            })
          }
          className={fieldClass}
        />
      </label>

      <label className="block text-sm font-medium">
        Dietary preference

        <select
          value={value.diet}
          onChange={event =>
            onChange({
              ...value,
              diet: event.target.value as Diet
            })
          }
          className={fieldClass}
        >
          {diets.map(diet => (
            <option key={diet} value={diet}>
              {diet}
            </option>
          ))}
        </select>
      </label>

      <label className="block text-sm font-medium">
        Budget (₹)

        <input
          required
          type="number"
          min={1}
          max={2147483647}
          step={1}
          value={value.budget || ''}
          onChange={event =>
            onChange({
              ...value,
              budget: Number(event.target.value)
            })
          }
          className={fieldClass}
        />
      </label>

      <fieldset>
        <legend className="text-sm font-medium">
          Food allergies
        </legend>

        <div className="mt-3 flex flex-wrap gap-2">
          {allergens.map(allergen => {
            const selected =
              value.allergens.includes(allergen)

            return (
              <button
                key={allergen}
                type="button"
                aria-pressed={selected}
                onClick={() =>
                  toggleAllergen(allergen)
                }
                className={
                  selected
                    ? 'rounded-full bg-brand px-4 py-2 text-sm capitalize text-white'
                    : 'rounded-full border border-border px-4 py-2 text-sm capitalize'
                }
              >
                {allergen.replaceAll('_', ' ')}
              </button>
            )
          })}
        </div>
      </fieldset>

    </div>
  )
}