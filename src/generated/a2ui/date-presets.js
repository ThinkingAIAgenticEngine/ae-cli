export const completeDaysByPreset = {
  last7CompleteDays: 7,
  last30CompleteDays: 30,
}         ;

export function isCompleteDaysPreset(
  preset                    ,
)                                              {
  return preset !== undefined && Object.hasOwn(completeDaysByPreset, preset);
}

export function isCompleteDaysDefault(
  value                                                   ,
)                                                                           {
  return Boolean(value?.timeZone && isCompleteDaysPreset(value.preset));
}
