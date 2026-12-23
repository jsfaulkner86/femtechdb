import { useState } from 'react';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from '@/components/ui/command';
import { Button } from '@/components/ui/button';
import { FemtechCategory, categoryLabels } from '@/types/company';
import { useLanguage } from '@/contexts/LanguageContext';
import { 
  Baby, 
  Heart, 
  Brain, 
  Flower2, 
  Stethoscope, 
  ActivitySquare,
  Sparkles,
  Pill,
  Video,
  TestTube,
  Moon,
  MoreHorizontal,
  TrendingUp,
  Users,
  Cpu,
  HeartPulse,
  Bone,
  Ribbon,
  ShieldPlus,
  Droplets,
  CircleDot,
  Waves,
  Smartphone,
  Sprout,
  HeartHandshake,
  Dna,
  Target,
  Egg,
  Calendar,
  FlaskConical,
  Check,
  ChevronsUpDown
} from 'lucide-react';

const categoryIcons: Record<FemtechCategory, React.ElementType> = {
  fertility: Flower2,
  pregnancy: Baby,
  postpartum: HeartHandshake,
  menstrual_health: Moon,
  menopause: Sparkles,
  sexual_health: Heart,
  mental_health: Brain,
  general_wellness: ActivitySquare,
  chronic_conditions: Pill,
  diagnostics: TestTube,
  telehealth: Video,
  precision_medicine_ai: Cpu,
  investors: TrendingUp,
  rd_centers: FlaskConical,
  resources_community: Users,
  reproductive_health: Sprout,
  maternal_health: Dna,
  hormonal_health: Droplets,
  gynecological_health: ShieldPlus,
  endometriosis: Target,
  heart_disease: HeartPulse,
  pelvic_health: Waves,
  bone_health: Bone,
  cancer: Ribbon,
  mobile_apps: Smartphone,
  pcos: Egg,
  conferences: Calendar,
  preconception_care: Baby,
  other: MoreHorizontal,
};

// Colorful icon colors for each category
const categoryIconColors: Record<FemtechCategory | 'all', string> = {
  all: 'text-teal',
  fertility: 'text-pink-500',
  pregnancy: 'text-coral',
  postpartum: 'text-rose-400',
  menstrual_health: 'text-purple-500',
  menopause: 'text-amber-500',
  sexual_health: 'text-red-400',
  mental_health: 'text-indigo-500',
  general_wellness: 'text-emerald-500',
  chronic_conditions: 'text-slate-500',
  diagnostics: 'text-cyan-500',
  telehealth: 'text-blue-500',
  precision_medicine_ai: 'text-fuchsia-500',
  investors: 'text-green-600',
  rd_centers: 'text-teal',
  resources_community: 'text-violet-500',
  reproductive_health: 'text-pink-400',
  maternal_health: 'text-orange-400',
  hormonal_health: 'text-yellow-500',
  gynecological_health: 'text-teal-500',
  endometriosis: 'text-purple-400',
  heart_disease: 'text-red-500',
  pelvic_health: 'text-blue-400',
  bone_health: 'text-gray-500',
  cancer: 'text-pink-600',
  mobile_apps: 'text-sky-500',
  pcos: 'text-violet-500',
  conferences: 'text-amber-500',
  preconception_care: 'text-pink-500',
  other: 'text-gray-500',
};

interface CategoryFilterProps {
  selectedCategory: FemtechCategory | 'all';
  onCategoryChange: (category: FemtechCategory | 'all') => void;
}

export function CategoryFilter({ selectedCategory, onCategoryChange }: CategoryFilterProps) {
  const { t } = useLanguage();
  const [open, setOpen] = useState(false);
  const categories: (FemtechCategory | 'all')[] = [
    'all',
    'fertility',
    'preconception_care',
    'reproductive_health',
    'pregnancy',
    'maternal_health',
    'postpartum',
    'menstrual_health',
    'menopause',
    'hormonal_health',
    'sexual_health',
    'mental_health',
    'gynecological_health',
    'endometriosis',
    'pelvic_health',
    'chronic_conditions',
    'heart_disease',
    'bone_health',
    'cancer',
    'general_wellness',
    'diagnostics',
    'telehealth',
    'precision_medicine_ai',
    'mobile_apps',
    'pcos',
    'investors',
    'rd_centers',
    'resources_community',
    'conferences',
  ];

  const SelectedIcon = selectedCategory === 'all' ? Stethoscope : categoryIcons[selectedCategory];
  const selectedLabel = selectedCategory === 'all' ? t('All Categories') : t(categoryLabels[selectedCategory]);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          variant="outline"
          role="combobox"
          aria-expanded={open}
          aria-label={`${t('Category')}: ${selectedLabel}`}
          className="h-14 w-full justify-between gap-2 rounded-2xl border-2 bg-card px-4 text-base text-foreground shadow-md hover:bg-muted sm:w-64"
        >
          <SelectedIcon className="h-5 w-5 shrink-0 text-accent" />
          <span className="truncate">{selectedLabel}</span>
          <ChevronsUpDown className="h-4 w-4 shrink-0 text-muted-foreground" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-[var(--radix-popover-trigger-width)] min-w-64 max-w-[calc(100vw-2rem)] p-0">
        <Command>
          <CommandInput placeholder={t('Search categories...')} aria-label={t('Search categories')} />
          <CommandList>
            <CommandEmpty>{t('No categories found.')}</CommandEmpty>
            <CommandGroup>
              {categories.map((category) => {
                const Icon = category === 'all' ? Stethoscope : categoryIcons[category];
                const label = category === 'all' ? t('All Categories') : t(categoryLabels[category]);
                return (
                  <CommandItem
                    key={category}
                    value={category}
                    keywords={[label, category === 'all' ? 'All Categories' : categoryLabels[category]]}
                    onSelect={() => {
                      onCategoryChange(category);
                      setOpen(false);
                    }}
                    className="gap-2 py-3"
                  >
                    <Icon className={`h-4 w-4 shrink-0 ${categoryIconColors[category]}`} />
                    <span className="flex-1">{label}</span>
                    {selectedCategory === category && <Check className="h-4 w-4" />}
                  </CommandItem>
                );
              })}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
