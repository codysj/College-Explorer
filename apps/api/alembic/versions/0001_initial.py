"""initial schema

Revision ID: 0001
Revises: 
"""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

from sqlalchemy.dialects import postgresql

revision: str = '0001'
down_revision: Union[str, None] = None
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table('datasets',
    sa.Column('version', sa.String(length=40), nullable=False),
    sa.Column('refreshed_at', sa.DateTime(timezone=True), nullable=False),
    sa.Column('loaded_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
    sa.Column('reporting_years', postgresql.JSONB(astext_type=sa.Text()), nullable=False),
    sa.PrimaryKeyConstraint('version')
    )
    op.create_table('events',
    sa.Column('id', sa.BigInteger(), sa.Identity(always=False), nullable=False),
    sa.Column('name', sa.String(length=40), nullable=False),
    sa.Column('school_id', sa.Integer(), nullable=True),
    sa.Column('visitor', sa.String(length=16), nullable=False),
    sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
    sa.PrimaryKeyConstraint('id')
    )
    op.create_index(op.f('ix_events_created_at'), 'events', ['created_at'], unique=False)
    op.create_table('programs',
    sa.Column('cip4', sa.String(length=4), nullable=False),
    sa.Column('title', sa.String(length=200), nullable=False),
    sa.Column('earnings_national', sa.Integer(), nullable=True),
    sa.PrimaryKeyConstraint('cip4')
    )
    op.create_table('schools',
    sa.Column('id', sa.Integer(), autoincrement=False, nullable=False),
    sa.Column('name', sa.String(length=200), nullable=False),
    sa.Column('nicknames', postgresql.ARRAY(sa.String()), server_default='{}', nullable=False),
    sa.Column('city', sa.String(length=100), nullable=False),
    sa.Column('state', sa.String(length=2), nullable=False),
    sa.Column('region', sa.String(length=20), nullable=False),
    sa.Column('latitude', sa.Float(), nullable=True),
    sa.Column('longitude', sa.Float(), nullable=True),
    sa.Column('control', sa.String(length=10), nullable=False),
    sa.Column('setting', sa.String(length=10), nullable=True),
    sa.Column('website', sa.String(), nullable=True),
    sa.Column('price_calculator_url', sa.String(), nullable=True),
    sa.Column('undergraduates', sa.Integer(), nullable=True),
    sa.Column('women_share', sa.Float(), nullable=True),
    sa.Column('first_generation_share', sa.Float(), nullable=True),
    sa.Column('pell_share', sa.Float(), nullable=True),
    sa.Column('race_ethnicity', postgresql.JSONB(astext_type=sa.Text()), server_default='{}', nullable=False),
    sa.Column('admission_rate', sa.Float(), nullable=True),
    sa.Column('open_admission', sa.Boolean(), server_default=sa.text('false'), nullable=False),
    sa.Column('test_policy', sa.String(length=20), server_default='unknown', nullable=False),
    sa.Column('sat_reading_25', sa.Integer(), nullable=True),
    sa.Column('sat_reading_75', sa.Integer(), nullable=True),
    sa.Column('sat_math_25', sa.Integer(), nullable=True),
    sa.Column('sat_math_75', sa.Integer(), nullable=True),
    sa.Column('act_25', sa.Integer(), nullable=True),
    sa.Column('act_75', sa.Integer(), nullable=True),
    sa.Column('cost_of_attendance', sa.Integer(), nullable=True),
    sa.Column('tuition_in_state', sa.Integer(), nullable=True),
    sa.Column('tuition_out_of_state', sa.Integer(), nullable=True),
    sa.Column('net_price', sa.Integer(), nullable=True),
    sa.Column('net_price_0_30k', sa.Integer(), nullable=True),
    sa.Column('net_price_30_48k', sa.Integer(), nullable=True),
    sa.Column('net_price_48_75k', sa.Integer(), nullable=True),
    sa.Column('net_price_75_110k', sa.Integer(), nullable=True),
    sa.Column('net_price_110k_plus', sa.Integer(), nullable=True),
    sa.Column('average_grant', sa.Integer(), nullable=True),
    sa.Column('median_debt', sa.Integer(), nullable=True),
    sa.Column('graduation_rate', sa.Float(), nullable=True),
    sa.Column('graduation_rate_4yr', sa.Float(), nullable=True),
    sa.Column('retention_rate', sa.Float(), nullable=True),
    sa.Column('median_earnings', sa.Integer(), nullable=True),
    sa.Column('student_faculty_ratio', sa.Float(), nullable=True),
    sa.Column('housing', sa.Boolean(), nullable=True),
    sa.Column('athletics_division', sa.String(length=10), nullable=True),
    sa.Column('research_level', sa.String(length=12), nullable=True),
    sa.Column('focus', postgresql.ARRAY(sa.String()), server_default='{}', nullable=False),
    sa.Column('religious_affiliation', sa.String(), nullable=True),
    sa.Column('program_mix', postgresql.JSONB(astext_type=sa.Text()), server_default='{}', nullable=False),
    sa.CheckConstraint("control IN ('public', 'private')", name='ck_schools_control'),
    sa.CheckConstraint("setting IN ('city', 'suburb', 'town', 'rural')", name='ck_schools_setting'),
    sa.CheckConstraint('admission_rate BETWEEN 0 AND 1', name='ck_schools_admission_rate'),
    sa.CheckConstraint('first_generation_share BETWEEN 0 AND 1', name='ck_schools_first_generation_share'),
    sa.CheckConstraint('graduation_rate BETWEEN 0 AND 1', name='ck_schools_graduation_rate'),
    sa.CheckConstraint('graduation_rate_4yr BETWEEN 0 AND 1', name='ck_schools_graduation_rate_4yr'),
    sa.CheckConstraint('pell_share BETWEEN 0 AND 1', name='ck_schools_pell_share'),
    sa.CheckConstraint('retention_rate BETWEEN 0 AND 1', name='ck_schools_retention_rate'),
    sa.CheckConstraint('women_share BETWEEN 0 AND 1', name='ck_schools_women_share'),
    sa.PrimaryKeyConstraint('id')
    )
    op.create_table('workspaces',
    sa.Column('code_hash', sa.String(length=64), nullable=False),
    sa.Column('data', postgresql.JSONB(astext_type=sa.Text()), nullable=False),
    sa.Column('version', sa.Integer(), server_default='1', nullable=False),
    sa.Column('updated_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
    sa.PrimaryKeyConstraint('code_hash')
    )
    op.create_index(op.f('ix_workspaces_updated_at'), 'workspaces', ['updated_at'], unique=False)
    op.create_table('school_programs',
    sa.Column('school_id', sa.Integer(), nullable=False),
    sa.Column('cip4', sa.String(length=4), nullable=False),
    sa.Column('earnings', sa.Integer(), nullable=True),
    sa.Column('debt', sa.Integer(), nullable=True),
    sa.ForeignKeyConstraint(['cip4'], ['programs.cip4'], ),
    sa.ForeignKeyConstraint(['school_id'], ['schools.id'], ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('school_id', 'cip4')
    )


def downgrade() -> None:
    op.drop_table('school_programs')
    op.drop_index(op.f('ix_workspaces_updated_at'), table_name='workspaces')
    op.drop_table('workspaces')
    op.drop_table('schools')
    op.drop_table('programs')
    op.drop_index(op.f('ix_events_created_at'), table_name='events')
    op.drop_table('events')
    op.drop_table('datasets')
