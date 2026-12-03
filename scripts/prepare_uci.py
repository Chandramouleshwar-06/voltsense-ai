"""Convert the official UCI semicolon-delimited TXT file to VoltSense training CSV."""
import argparse
from pathlib import Path
import pandas as pd
p=argparse.ArgumentParser();p.add_argument('input');p.add_argument('--output',default='uci_household_hourly.csv');a=p.parse_args()
df=pd.read_csv(a.input,sep=';',na_values=['?'],low_memory=False)
df.columns=[c.strip() for c in df.columns]
if not {'Date','Time','Global_active_power'}.issubset(df.columns): raise SystemExit('Expected UCI columns Date, Time, Global_active_power')
df['timestamp']=pd.to_datetime(df['Date'].astype(str)+' '+df['Time'].astype(str),dayfirst=True,errors='coerce')
df['Global_active_power']=pd.to_numeric(df['Global_active_power'],errors='coerce')
df=df.dropna(subset=['timestamp']).sort_values('timestamp')
df[['timestamp','Global_active_power']].to_csv(a.output,index=False)
print(f'Wrote {len(df):,} minute rows to {a.output}. Missing power values are retained as blanks for the training resampler to handle.')
