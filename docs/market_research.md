# VoltSense AI — Market and Source Notes

Research checked 29 November 2026. This is a qualitative competitor scan, not a quantified market-size report.

## Why the problem matters

The International Energy Agency's *Energy Efficiency 2025* reports that buildings account for around 30% of global energy demand; residential buildings make up about 70% of building energy demand. The IEA's 2026 Special Report on Buildings Efficiency states that buildings account for around 30% of total final energy consumption and half of global electricity consumption. These figures establish the importance of building energy efficiency, not the addressable market size for VoltSense.

## Dataset candidate

UCI Individual Household Electric Power Consumption: 2,075,259 minute-level measurements, nine features, collected in one household in Sceaux, France from December 2006 to November 2010. The repository reports missing values of approximately 1.25% and a CC BY 4.0 licence. It is suitable for an initial forecasting experiment, but its single-household and historical coverage limit generalisation. Cite as: Hebrail, G. & Berard, A. (2006). *Individual Household Electric Power Consumption* [Dataset]. UCI Machine Learning Repository. https://doi.org/10.24432/C58K54.

## Competitor landscape (official product information)

| Competitor | Publicly described capabilities | Implication for VoltSense | Pricing evidence |
|---|---|---|---|
| Schneider Electric EcoStruxure Building / Building Advisor | Energy monitoring, analytics, forecasting/optimisation, granular building/floor/zone data, portfolio views and building operations integration. | Strong enterprise incumbent; VoltSense should not claim feature superiority. Differentiate through lightweight CSV-first onboarding, a student-prototype / small-site workflow and transparent model cards. | Public pages reviewed do not provide a generally applicable list price; quote/demo-led. |
| Siemens Building X Energy Manager | Multi-site energy dashboards, submetering, KPIs, AI/ML anomaly detection, forecasts, benchmarking and reporting. | Strong portfolio-scale platform; likely targets facilities and enterprise operations. VoltSense can focus on smaller buyers and low-friction uploads. | Public pages reviewed do not provide a generally applicable list price; quote/demo-led. |
| Honeywell Forge for Buildings / Sustainability+ | Building operations analytics, energy and carbon monitoring, predictive analytics and optimisation. | Another established BMS-connected platform; VoltSense's initial wedge is software-only analysis from exported meter CSVs. | Public page references subscription packages, but no comparable public list price for this product was verified. |

## Market positioning and assumptions

Initial customer hypotheses: hostel/campus facility teams, apartment associations, small commercial property managers and energy service providers. End users include residents and facility operators. Buyers are likely property/facility managers, association committees or business owners. These are hypotheses to validate through interviews and pilots, not proven demand.

Proposed differentiation: (1) upload-first workflow without mandatory meter hardware; (2) transparent forecast and anomaly model outputs; (3) explainable unit conversions and bill-estimate assumptions; (4) lower-complexity small-site entry point; (5) exportable analysis for facility teams.

## Indicative pricing hypotheses (not verified market prices)

- Household: ₹99–₹199/month for one meter and basic forecasts.
- Small building/hostel: ₹1,499–₹4,999/month depending on meter count and reporting.
- Enterprise: annual quote after integration, security and support scoping.

These are willingness-to-pay hypotheses for customer discovery. They are not based on competitor list prices.

## Primary references

1. IEA (2025), *Energy Efficiency 2025 — Buildings*. https://www.iea.org/reports/energy-efficiency-2025/buildings
2. IEA (2026), *Special Report on Buildings Efficiency — Executive Summary*. https://www.iea.org/reports/special-report-on-buildings-efficiency/executive-summary
3. UCI Machine Learning Repository, dataset 235. https://archive.ics.uci.edu/dataset/235/individual%2Bhousehold%2Belectric%2Bpower%2Bconsumption
4. Schneider Electric India, EcoStruxure large-building energy management. https://www.se.com/in/en/work/software/ecostruxure-building/large-buildings-energy-management/
5. Schneider Electric India, EcoStruxure Building Operation. https://www.se.com/in/en/product-range/62111-ecostruxure-building-operation-software/
6. Siemens, Building X Energy Manager. https://www.siemens.com/en-gb/products/building-x/applications/energy-manager/
7. Honeywell, Forge Value+ for Buildings. https://buildings.honeywell.com/in/en/products/by-category/building-management/software/cloud-software/forge-value-plus
