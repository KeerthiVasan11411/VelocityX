// Shared lightweight catalog; server manifest checks need no rendering modules.
export const VEHICLES = [
    ["executive-sedan", "Executive Sedan"],
    ["sport-sedan", "Sport Sedan"],
    ["luxury-limousine", "Luxury Limousine"],
    ["boxy-off-roader", "Boxy Off-Roader"],
    ["muscle-coupe", "Muscle Coupe"],
    ["retro-city-car", "Retro City Car"],
    ["electric-fastback", "Electric Fastback"],
    ["mid-engine-supercar", "Mid-Engine Supercar"],
    ["rear-engine-sports-coupe", "Rear-Engine Sports Coupe"],
].map(([id, name]) => ({
    id,
    name,
    url: `/assets/vehicles/${id}.glb`,
}));
